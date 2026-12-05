// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable2Step.sol";

/**
 * @title FreightEscrowV3
 * @notice Revision of FreightEscrowV2 that addresses the review findings on the deployed artifact.
 *
 * Changes relative to V2 (finding / review-comment ids in brackets):
 *  1. Fee is EARNED ONLY ON RELEASE. V2 accrued the fee at creation, so the owner could withdraw the
 *     fee of an unsettled shipment and the later refund reverted on underflow, stranding the escrow
 *     [F1]. V3 keeps the fee inside the escrow until release; a refund returns the gross amount.
 *  2. ETA-ANCHORED, STATUS-DEPENDENT DEADLINE. The refund deadline is eta + 72 h while PENDING and
 *     eta + 7 d once the payee has committed the AWB, instead of createdAt + 7 d [F3, #5, #6].
 *     The payer may extend (never shorten) the ETA for a delayed flight.
 *  3. PERMISSIONLESS TIMEOUT. Anyone may trigger the refund; value is credited to the payer's pull
 *     ledger, so the caller gains nothing [F2].
 *  4. ORACLE QUORUM FROZEN PER SHIPMENT. Each shipment records the oracle epoch and M at creation;
 *     only oracles authorised in that epoch count, and later governance changes cannot alter the
 *     quorum of an escrow whose funds are already locked [F4, #4].
 *  5. M >= 2, N >= M + 1, TIMELOCKED GOVERNANCE. The owner can never be an oracle; the initial set
 *     and M are fixed in the constructor, and every later change to the set or to M must be queued
 *     with its parameters in a readable event, waits GOV_DELAY, and expires GOV_EXPIRY later
 *     [F5, #4, #20]. Ownership transfer is two-step and cannot go to an oracle address.
 *  6. PACKED STORAGE. Shipment metadata strings move to event data and the struct is packed into
 *     five slots [#16].
 *  7. FEE-ON-TRANSFER GUARD. createShipment rejects tokens that deliver less than `amount` [#3].
 *  8. ON-CHAIN CONSERVATION ACCOUNTING. totalEscrowed + totalOwed + accruedFees is the contract's
 *     exact liability, checked by the invariant test suite [#14].
 */
contract FreightEscrowV3 is ReentrancyGuard, Ownable2Step {
    using SafeERC20 for IERC20;

    // ── Constants ──────────────────────────────────────────────────────────────
    uint256 public constant PLATFORM_FEE_BPS = 50;      // 0.5%
    uint256 public constant MAX_BPS          = 10_000;

    /// Grace after scheduled arrival while the payee has not committed the AWB.
    uint64 public constant PENDING_GRACE   = 72 hours;
    /// Grace after scheduled arrival once the payee has performed (AWB committed).
    uint64 public constant PERFORMED_GRACE = 7 days;
    /// Upper bound on how far ahead the ETA may lie, bounding the payer's capital lock.
    uint64 public constant MAX_ETA_LEAD    = 30 days;

    uint8  public constant MIN_CONFIRMATIONS = 2;
    uint64 public constant GOV_DELAY         = 2 days;
    /// A queued change must be executed within this window after it matures, or be re-queued.
    uint64 public constant GOV_EXPIRY        = 7 days;

    // ── Immutable config ───────────────────────────────────────────────────────
    IERC20 public immutable paymentToken;

    // ── Oracle set, versioned by epoch ─────────────────────────────────────────
    struct OracleAuth {
        uint64 fromEpoch;   // 0 = never authorised
        uint64 untilEpoch;  // exclusive; type(uint64).max while active
    }
    mapping(address => OracleAuth) public oracleAuth;
    uint64 public oracleEpoch;                 // advanced on every change to the set or to M
    uint8  public oracleCount;                 // N (currently active)
    uint8  public requiredConfirmations;       // M for shipments created from now on

    // ── Governance timelock ────────────────────────────────────────────────────
    mapping(bytes32 => uint64) public govQueuedAt;

    // ── Forwarder registry (identity) ──────────────────────────────────────────
    struct Forwarder {
        bool   registered;
        bool   verified;
        string name;
        string country;
    }
    mapping(address => Forwarder) public forwarders;
    bool public requireVerifiedForwarders;

    // ── Shipment state ─────────────────────────────────────────────────────────
    enum ShipmentStatus { PENDING, AWB_SUBMITTED, RCF_CONFIRMED, COMPLETED, REFUNDED }

    struct Shipment {
        // slot 0
        address forwarderB;           // payer
        uint64  createdAt;
        ShipmentStatus status;
        uint8   confirmations;
        uint8   requiredAtCreation;   // M frozen at creation
        // slot 1
        address forwarderA;           // payee
        uint64  eta;                  // scheduled arrival (unix seconds)
        // slot 2
        uint128 amount;               // net amount credited to A on success (alpha - phi)
        uint128 platformFee;          // phi, earned by the platform only on release
        // slot 3
        bytes32 awbDocHash;
        // slot 4
        uint64  epochAtCreation;      // oracle set frozen at creation
        uint64  awbSubmittedAt;
    }

    mapping(string => Shipment) private _shipments;
    mapping(string => mapping(address => bool)) public hasAttested;
    string[] public allAWBNumbers;

    // ── Accounting (pull-over-push) ────────────────────────────────────────────
    mapping(address => uint256) public pendingWithdrawals;
    uint256 public totalEscrowed;   // gross value of open (PENDING / AWB_SUBMITTED) shipments
    uint256 public totalOwed;       // sum of pendingWithdrawals
    uint256 public accruedFees;     // fees of RELEASED shipments not yet withdrawn by the owner

    // ── Events ─────────────────────────────────────────────────────────────────
    event ShipmentCreated(
        string indexed awbKey, string awbNumber, address indexed forwarderA, address indexed forwarderB,
        uint256 netAmount, uint256 fee, uint64 eta, uint64 oracleEpoch, uint8 required,
        string flightNumber, string origin, string destination, string cargoDescription
    );
    event AWBSubmitted(string indexed awbKey, bytes32 awbDocHash, address submittedBy);
    event EtaExtended(string indexed awbKey, uint64 oldEta, uint64 newEta);
    event RCFAttested(string indexed awbKey, address indexed oracle, uint256 confirmations, uint256 required);
    event RCFConfirmed(string indexed awbKey);
    event PaymentReleased(string indexed awbKey, address indexed forwarderA, uint256 amount);
    event Refunded(string indexed awbKey, address indexed forwarderB, uint256 amount, address triggeredBy);
    event Withdrawal(address indexed account, uint256 amount);
    event FeesWithdrawn(address indexed to, uint256 amount);
    event OracleChangeQueued(bytes32 indexed actionId, address indexed oracle, bool authorized, uint64 executableAt, uint64 expiresAt);
    event ThresholdChangeQueued(bytes32 indexed actionId, uint8 required, uint64 executableAt, uint64 expiresAt);
    event GovCancelled(bytes32 indexed actionId);
    event OracleUpdated(address indexed oracle, bool authorized, uint64 epoch);
    event RequiredConfirmationsUpdated(uint8 required, uint64 epoch);
    event ForwarderRegistered(address indexed forwarder, string name, string country);
    event ForwarderVerified(address indexed forwarder, bool verified);
    event RequireVerifiedForwardersUpdated(bool required);

    modifier shipmentExists(string calldata awbNumber) {
        require(_shipments[awbNumber].forwarderB != address(0), "Shipment not found");
        _;
    }

    // ── Constructor ────────────────────────────────────────────────────────────
    /**
     * @param token          ERC-20 stablecoin used for settlement
     * @param initialOracles initial attestor set (N >= M + 1, distinct, non-zero, not the owner);
     *                       seeded without timelock
     * @param initialM       initial threshold, MIN_CONFIRMATIONS <= M <= N - 1, so that one attestor
     *                       going offline cannot block release
     */
    constructor(address token, address[] memory initialOracles, uint8 initialM) Ownable(msg.sender) {
        require(token != address(0), "token=0");
        require(initialM >= MIN_CONFIRMATIONS, "bad M");
        require(initialOracles.length >= uint256(initialM) + 1 && initialOracles.length <= type(uint8).max, "bad N");
        paymentToken = IERC20(token);

        oracleEpoch = 1;
        for (uint256 i = 0; i < initialOracles.length; i++) {
            address o = initialOracles[i];
            require(o != address(0), "oracle=0");
            require(o != msg.sender, "Owner cannot be oracle");
            require(oracleAuth[o].fromEpoch == 0, "duplicate oracle");
            oracleAuth[o] = OracleAuth(1, type(uint64).max);
            emit OracleUpdated(o, true, 1);
        }
        oracleCount = uint8(initialOracles.length);
        requiredConfirmations = initialM;
        emit RequiredConfirmationsUpdated(initialM, 1);
    }

    // ── Forwarder registry ─────────────────────────────────────────────────────
    function registerForwarder(string calldata name, string calldata country) external {
        Forwarder storage f = forwarders[msg.sender];
        f.registered = true;
        f.name       = name;
        f.country    = country;
        emit ForwarderRegistered(msg.sender, name, country);
    }

    function verifyForwarder(address forwarder, bool verified) external onlyOwner {
        require(forwarders[forwarder].registered, "Not registered");
        forwarders[forwarder].verified = verified;
        emit ForwarderVerified(forwarder, verified);
    }

    function setRequireVerifiedForwarders(bool required) external onlyOwner {
        requireVerifiedForwarders = required;
        emit RequireVerifiedForwardersUpdated(required);
    }

    // ── Core flow ──────────────────────────────────────────────────────────────

    /**
     * @notice Step 1: Forwarder B escrows `amount` (gross) of the stablecoin.
     * @param eta scheduled arrival time of the flight (unix seconds), now < eta <= now + MAX_ETA_LEAD
     */
    function createShipment(
        string calldata awbNumber,
        address forwarderA,
        string calldata flightNumber,
        string calldata origin,
        string calldata destination,
        string calldata cargoDesc,
        uint256 amount,
        uint64 eta
    ) external nonReentrant {
        require(amount > 0, "Must deposit funds");
        require(amount <= type(uint128).max, "Amount too large");
        require(forwarderA != address(0), "Invalid forwarder A address");
        require(forwarderA != msg.sender, "Cannot be own counterparty");
        require(bytes(awbNumber).length > 0, "AWB number required");
        require(_shipments[awbNumber].forwarderB == address(0), "AWB already exists");
        require(eta > block.timestamp && eta <= block.timestamp + MAX_ETA_LEAD, "ETA out of bounds");

        if (requireVerifiedForwarders) {
            require(forwarders[msg.sender].verified, "Payer not verified");
            require(forwarders[forwarderA].verified, "Payee not verified");
        }

        uint256 fee = (amount * PLATFORM_FEE_BPS) / MAX_BPS;
        uint8 m = requiredConfirmations;
        uint64 epoch = oracleEpoch;

        _shipments[awbNumber] = Shipment({
            forwarderB:         msg.sender,
            createdAt:          uint64(block.timestamp),
            status:             ShipmentStatus.PENDING,
            confirmations:      0,
            requiredAtCreation: m,
            forwarderA:         forwarderA,
            eta:                eta,
            amount:             uint128(amount - fee),
            platformFee:        uint128(fee),
            awbDocHash:         bytes32(0),
            epochAtCreation:    epoch,
            awbSubmittedAt:     0
        });
        allAWBNumbers.push(awbNumber);
        totalEscrowed += amount;

        emit ShipmentCreated(
            awbNumber, awbNumber, forwarderA, msg.sender, amount - fee, fee, eta, epoch, m,
            flightNumber, origin, destination, cargoDesc
        );

        // Interaction last (checks-effects-interactions). A short delivery reverts the whole call.
        uint256 balBefore = paymentToken.balanceOf(address(this));
        paymentToken.safeTransferFrom(msg.sender, address(this), amount);
        require(paymentToken.balanceOf(address(this)) - balBefore >= amount, "Fee-on-transfer token unsupported");
    }

    /// @notice Step 2: Forwarder A commits the keccak256 hash of the e-AWB.
    function submitAWB(string calldata awbNumber, bytes32 docHash) external shipmentExists(awbNumber) {
        Shipment storage s = _shipments[awbNumber];
        require(msg.sender == s.forwarderA, "Only Forwarder A can submit AWB");
        require(s.status == ShipmentStatus.PENDING, "Invalid status");
        require(docHash != bytes32(0), "Invalid document hash");
        require(block.timestamp < s.eta + PENDING_GRACE, "Submission window closed");

        s.awbDocHash     = docHash;
        s.status         = ShipmentStatus.AWB_SUBMITTED;
        s.awbSubmittedAt = uint64(block.timestamp);
        emit AWBSubmitted(awbNumber, docHash, msg.sender);
    }

    /// @notice The payer may push the ETA later (e.g. a delayed or re-booked flight); never earlier.
    function extendEta(string calldata awbNumber, uint64 newEta) external shipmentExists(awbNumber) {
        Shipment storage s = _shipments[awbNumber];
        require(msg.sender == s.forwarderB, "Only Forwarder B can extend");
        require(s.status == ShipmentStatus.PENDING || s.status == ShipmentStatus.AWB_SUBMITTED, "Already settled");
        require(block.timestamp < refundDeadline(awbNumber), "Deadline passed");
        require(newEta > s.eta && newEta <= block.timestamp + MAX_ETA_LEAD, "ETA out of bounds");
        emit EtaExtended(awbNumber, s.eta, newEta);
        s.eta = newEta;
    }

    /**
     * @notice Step 3: an oracle authorised in the shipment's frozen epoch attests RCF.
     *         Releases once the M frozen at creation is reached. RCF may arrive while PENDING:
     *         an airline RCF for this AWB evidences carriage even if A never committed the hash.
     */
    function attestRCF(string calldata awbNumber) external nonReentrant shipmentExists(awbNumber) {
        Shipment storage s = _shipments[awbNumber];
        require(isOracleFor(awbNumber, msg.sender), "Not authorized oracle");
        require(
            s.status == ShipmentStatus.AWB_SUBMITTED || s.status == ShipmentStatus.PENDING,
            "Invalid status for RCF"
        );
        require(!hasAttested[awbNumber][msg.sender], "Oracle already attested");
        // After the deadline only the refund path is open, so the outcome depends on time, not on
        // who gets a transaction ordered first.
        require(block.timestamp < refundDeadline(awbNumber), "Deadline passed");

        hasAttested[awbNumber][msg.sender] = true;
        uint8 c = s.confirmations + 1;
        s.confirmations = c;
        emit RCFAttested(awbNumber, msg.sender, c, s.requiredAtCreation);

        if (c >= s.requiredAtCreation) {
            emit RCFConfirmed(awbNumber);
            _release(awbNumber, s);
        }
    }

    /// @notice Cooperative fast path: B confirms receipt once the AWB is committed.
    function confirmByForwarderB(string calldata awbNumber) external nonReentrant shipmentExists(awbNumber) {
        Shipment storage s = _shipments[awbNumber];
        require(msg.sender == s.forwarderB, "Only Forwarder B can confirm");
        require(s.status == ShipmentStatus.AWB_SUBMITTED, "AWB not yet submitted");
        emit RCFConfirmed(awbNumber);
        _release(awbNumber, s);
    }

    /// @notice Refund deadline for an open shipment (type(uint64).max once settled or if unknown).
    function refundDeadline(string calldata awbNumber) public view returns (uint64) {
        Shipment storage s = _shipments[awbNumber];
        if (s.forwarderB == address(0)) return type(uint64).max;
        if (s.status == ShipmentStatus.PENDING) return s.eta + PENDING_GRACE;
        if (s.status == ShipmentStatus.AWB_SUBMITTED) return s.eta + PERFORMED_GRACE;
        return type(uint64).max;
    }

    /**
     * @notice Liveness fallback. Permissionless: anyone may trigger it once the deadline has passed;
     *         the gross amount (net + fee) is credited to Forwarder B's pull ledger.
     */
    function claimTimeout(string calldata awbNumber) external nonReentrant shipmentExists(awbNumber) {
        Shipment storage s = _shipments[awbNumber];
        require(
            s.status == ShipmentStatus.PENDING || s.status == ShipmentStatus.AWB_SUBMITTED,
            "Already settled"
        );
        require(block.timestamp >= refundDeadline(awbNumber), "Timeout not reached");

        s.status = ShipmentStatus.REFUNDED;
        uint256 refund = uint256(s.amount) + s.platformFee;
        totalEscrowed -= refund;
        totalOwed += refund;
        pendingWithdrawals[s.forwarderB] += refund;
        emit Refunded(awbNumber, s.forwarderB, refund, msg.sender);
    }

    // ── Withdrawals (pull-over-push) ───────────────────────────────────────────
    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        require(amount > 0, "Nothing to withdraw");
        pendingWithdrawals[msg.sender] = 0;
        totalOwed -= amount;
        paymentToken.safeTransfer(msg.sender, amount);
        emit Withdrawal(msg.sender, amount);
    }

    /// @notice Owner withdraws fees of RELEASED shipments only; open escrows are never touched.
    function withdrawFees() external nonReentrant onlyOwner {
        uint256 amount = accruedFees;
        require(amount > 0, "No fees");
        accruedFees = 0;
        paymentToken.safeTransfer(owner(), amount);
        emit FeesWithdrawn(owner(), amount);
    }

    // ── Governance: timelocked oracle set & threshold ──────────────────────────
    function setOracleActionId(address oracle, bool authorized) public pure returns (bytes32) {
        return keccak256(abi.encode("setOracle", oracle, authorized));
    }

    function setRequiredActionId(uint8 m) public pure returns (bytes32) {
        return keccak256(abi.encode("setRequiredConfirmations", m));
    }

    /// @notice Announce an oracle-set change. The event names the oracle so counterparties can read it.
    function queueSetOracle(address oracle, bool authorized) external onlyOwner {
        bytes32 id = setOracleActionId(oracle, authorized);
        (uint64 at, uint64 exp) = _queue(id);
        emit OracleChangeQueued(id, oracle, authorized, at, exp);
    }

    /// @notice Announce a threshold change for shipments created after it executes.
    function queueSetRequiredConfirmations(uint8 m) external onlyOwner {
        bytes32 id = setRequiredActionId(m);
        (uint64 at, uint64 exp) = _queue(id);
        emit ThresholdChangeQueued(id, m, at, exp);
    }

    function cancelGovAction(bytes32 actionId) external onlyOwner {
        require(govQueuedAt[actionId] != 0, "Not queued");
        delete govQueuedAt[actionId];
        emit GovCancelled(actionId);
    }

    function setOracle(address oracle, bool authorized) external onlyOwner {
        require(oracle != address(0), "oracle=0");
        _consume(setOracleActionId(oracle, authorized));

        OracleAuth storage a = oracleAuth[oracle];
        bool active = a.fromEpoch != 0 && a.untilEpoch == type(uint64).max;
        uint64 next = oracleEpoch + 1;
        if (authorized) {
            require(oracle != owner(), "Owner cannot be oracle");
            // A removed address is retired for good: re-activating it would shift its window and
            // silently drop it from the quorum of shipments created during its first term.
            require(a.fromEpoch == 0, "Already active or retired");
            require(oracleCount < type(uint8).max, "Too many oracles");
            oracleAuth[oracle] = OracleAuth(next, type(uint64).max);
            oracleCount += 1;
        } else {
            require(active, "Not active");
            require(oracleCount - 1 >= uint256(requiredConfirmations) + 1, "Would make N <= M");
            a.untilEpoch = next;
            oracleCount -= 1;
        }
        oracleEpoch = next;
        emit OracleUpdated(oracle, authorized, next);
    }

    function setRequiredConfirmations(uint8 m) external onlyOwner {
        require(m >= MIN_CONFIRMATIONS && uint256(m) + 1 <= oracleCount, "2 <= M <= N - 1");
        _consume(setRequiredActionId(m));
        requiredConfirmations = m;
        oracleEpoch += 1;
        emit RequiredConfirmationsUpdated(m, oracleEpoch);
    }

    // ── Views ──────────────────────────────────────────────────────────────────
    function isOracleAt(address o, uint64 epoch) public view returns (bool) {
        OracleAuth storage a = oracleAuth[o];
        return a.fromEpoch != 0 && a.fromEpoch <= epoch && epoch < a.untilEpoch;
    }

    function isOracleFor(string calldata awbNumber, address o) public view returns (bool) {
        return isOracleAt(o, _shipments[awbNumber].epochAtCreation);
    }

    function isOracle(address o) external view returns (bool) {
        return isOracleAt(o, oracleEpoch);
    }

    function getShipment(string calldata awbNumber) external view returns (Shipment memory) {
        return _shipments[awbNumber];
    }

    function getAllShipments() external view returns (string[] memory) {
        return allAWBNumbers;
    }

    function getShipmentCount() external view returns (uint256) {
        return allAWBNumbers.length;
    }

    function getAttestation(string calldata awbNumber) external view returns (uint256 confirmations, uint256 required) {
        Shipment storage s = _shipments[awbNumber];
        return (s.confirmations, s.requiredAtCreation);
    }

    /// @notice Liabilities the contract must be able to pay; balanceOf(this) must never be below this.
    function totalLiabilities() external view returns (uint256) {
        return totalEscrowed + totalOwed + accruedFees;
    }

    // ── Internal ───────────────────────────────────────────────────────────────
    function _queue(bytes32 actionId) internal returns (uint64 executableAt, uint64 expiresAt) {
        uint64 queued = govQueuedAt[actionId];
        // an expired entry may be re-queued; a live one may not
        if (queued != 0) require(block.timestamp > queued + GOV_DELAY + GOV_EXPIRY, "Already queued");
        govQueuedAt[actionId] = uint64(block.timestamp);
        executableAt = uint64(block.timestamp) + GOV_DELAY;
        expiresAt = executableAt + GOV_EXPIRY;
    }

    function _consume(bytes32 actionId) internal {
        uint64 queued = govQueuedAt[actionId];
        require(queued != 0, "Not queued");
        require(block.timestamp >= queued + GOV_DELAY, "Timelocked");
        require(block.timestamp <= queued + GOV_DELAY + GOV_EXPIRY, "Expired");
        delete govQueuedAt[actionId];
    }

    /// @dev Ownership can never pass to an address that is or was an oracle.
    function _transferOwnership(address newOwner) internal override {
        require(oracleAuth[newOwner].fromEpoch == 0, "Oracle cannot own");
        super._transferOwnership(newOwner);
    }

    function _release(string calldata awbNumber, Shipment storage s) internal {
        s.status = ShipmentStatus.COMPLETED;
        uint256 net = s.amount;
        uint256 fee = s.platformFee;
        totalEscrowed -= net + fee;
        totalOwed += net;
        accruedFees += fee;
        pendingWithdrawals[s.forwarderA] += net;
        emit PaymentReleased(awbNumber, s.forwarderA, net);
    }
}
