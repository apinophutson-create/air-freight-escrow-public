// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title FreightEscrowV2
 * @notice Blockchain-Based Escrow and Release System for Air Freight (research-grade).
 *
 * Improvements over V1 (motivated by the "trustless escrow" thesis):
 *  1. Stablecoin settlement (ERC-20) instead of volatile ETH — freight is priced in fiat.
 *  2. Decentralized oracle: M-of-N attestation threshold instead of a single trusted oracle,
 *     mitigating the single-point-of-trust (the classic "Oracle Problem").
 *  3. Pull-over-push withdrawals — funds are credited then withdrawn by the payee,
 *     eliminating push-payment reentrancy / failed-transfer griefing (SWC-113/SWC-128 class).
 *  4. Configurable arbiter (a multisig / DAO / Kleros adapter) for dispute resolution,
 *     decoupling arbitration from the contract owner.
 *  5. On-chain forwarder registry (identity / optional KYC) to reduce wrong-address risk.
 *
 * Lifecycle:
 *   createShipment (B locks tokens) -> submitAWB (A) -> attestRCF x M (oracles)
 *   -> auto credit to A -> withdraw (A pulls). Disputes/timeouts handled separately.
 *
 * Only document hashes are stored on-chain (keccak256 of the e-AWB), never the raw document.
 */
contract FreightEscrowV2 is ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    // ── Constants ──────────────────────────────────────────────────────────────
    uint256 public constant TIMEOUT_PERIOD   = 7 days;
    uint256 public constant PLATFORM_FEE_BPS = 50;    // 0.5%
    uint256 public constant MAX_BPS          = 10_000;

    // ── Immutable config ───────────────────────────────────────────────────────
    IERC20 public immutable paymentToken;             // stablecoin used for settlement

    // ── Decentralized oracle (M-of-N) ──────────────────────────────────────────
    mapping(address => bool) public oracles;          // authorized attestors
    uint256 public oracleCount;                       // N
    uint256 public requiredConfirmations;             // M (1 <= M <= N)

    // ── Dispute arbitration (decoupled from owner) ─────────────────────────────
    address public arbiter;                           // can be a multisig / DAO / Kleros adapter

    // ── Forwarder registry (identity) ──────────────────────────────────────────
    struct Forwarder {
        bool   registered;
        bool   verified;        // set by owner/registrar after KYC
        string name;
        string country;         // e.g. "TH", "SG"
    }
    mapping(address => Forwarder) public forwarders;
    bool public requireVerifiedForwarders;            // enforcement toggle (off by default for demos)

    // ── Shipment state ─────────────────────────────────────────────────────────
    enum ShipmentStatus { PENDING, AWB_SUBMITTED, RCF_CONFIRMED, COMPLETED, REFUNDED, DISPUTED }

    struct Shipment {
        string  awbNumber;
        address forwarderA;       // payee (origin)
        address forwarderB;       // payer (destination)
        uint256 amount;           // net amount credited to A on success
        uint256 platformFee;      // 0.5%
        bytes32 awbDocHash;       // keccak256 of the e-AWB document
        ShipmentStatus status;
        uint256 createdAt;
        uint256 awbSubmittedAt;
        uint256 confirmations;    // current RCF attestations
        string  flightNumber;
        string  origin;
        string  destination;
        string  cargoDescription;
        bool    forwarderARaiseDispute;
        bool    forwarderBRaiseDispute;
    }

    mapping(string => Shipment) public shipments;                        // awb => Shipment
    mapping(string => mapping(address => bool)) public hasAttested;      // awb => oracle => attested?
    string[] public allAWBNumbers;
    uint256  public totalFeesCollected;

    // Pull-over-push ledger
    mapping(address => uint256) public pendingWithdrawals;

    // ── Events ─────────────────────────────────────────────────────────────────
    event ShipmentCreated(string indexed awbNumber, address indexed forwarderA, address indexed forwarderB, uint256 amount, string flightNumber, string origin, string destination);
    event AWBSubmitted(string indexed awbNumber, bytes32 awbDocHash, address submittedBy);
    event RCFAttested(string indexed awbNumber, address indexed oracle, uint256 confirmations, uint256 required);
    event RCFConfirmed(string indexed awbNumber);
    event PaymentReleased(string indexed awbNumber, address indexed forwarderA, uint256 amount);
    event Refunded(string indexed awbNumber, address indexed forwarderB, uint256 amount);
    event DisputeRaised(string indexed awbNumber, address raisedBy);
    event DisputeResolved(string indexed awbNumber, address winner, uint256 amount);
    event Withdrawal(address indexed account, uint256 amount);
    event OracleUpdated(address indexed oracle, bool authorized);
    event RequiredConfirmationsUpdated(uint256 required);
    event ArbiterUpdated(address indexed arbiter);
    event ForwarderRegistered(address indexed forwarder, string name, string country);
    event ForwarderVerified(address indexed forwarder, bool verified);

    // ── Modifiers ──────────────────────────────────────────────────────────────
    modifier onlyOracle() {
        require(oracles[msg.sender], "Not authorized oracle");
        _;
    }

    modifier onlyArbiter() {
        require(msg.sender == arbiter, "Not arbiter");
        _;
    }

    modifier shipmentExists(string calldata awbNumber) {
        require(shipments[awbNumber].forwarderB != address(0), "Shipment not found");
        _;
    }

    // ── Constructor ────────────────────────────────────────────────────────────
    /**
     * @param token    ERC-20 stablecoin used for settlement (e.g. USDC / CGX)
     * @param _arbiter Dispute arbiter (defaults to owner if zero address)
     */
    constructor(address token, address _arbiter) Ownable(msg.sender) {
        require(token != address(0), "token=0");
        paymentToken = IERC20(token);

        oracles[msg.sender] = true;   // deployer is the first oracle
        oracleCount = 1;
        requiredConfirmations = 1;    // demo default; raise for production decentralization

        arbiter = _arbiter == address(0) ? msg.sender : _arbiter;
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
    }

    // ── Core flow ──────────────────────────────────────────────────────────────

    /**
     * @notice Step 1: Forwarder B escrows `amount` of the stablecoin.
     * @dev B must `approve(this, amount)` on the token first.
     */
    function createShipment(
        string calldata awbNumber,
        address forwarderA,
        string calldata flightNumber,
        string calldata origin,
        string calldata destination,
        string calldata cargoDesc,
        uint256 amount
    ) external nonReentrant {
        require(amount > 0, "Must deposit funds");
        require(forwarderA != address(0), "Invalid forwarder A address");
        require(forwarderA != msg.sender, "Cannot be own counterparty");
        require(bytes(awbNumber).length > 0, "AWB number required");
        require(shipments[awbNumber].forwarderB == address(0), "AWB already exists");

        if (requireVerifiedForwarders) {
            require(forwarders[msg.sender].verified, "Payer not verified");
            require(forwarders[forwarderA].verified, "Payee not verified");
        }

        // Pull tokens into escrow (checks-effects-interactions: state set before external nothing else)
        paymentToken.safeTransferFrom(msg.sender, address(this), amount);

        uint256 fee = (amount * PLATFORM_FEE_BPS) / MAX_BPS;

        shipments[awbNumber] = Shipment({
            awbNumber:              awbNumber,
            forwarderA:             forwarderA,
            forwarderB:             msg.sender,
            amount:                 amount - fee,
            platformFee:            fee,
            awbDocHash:             bytes32(0),
            status:                 ShipmentStatus.PENDING,
            createdAt:              block.timestamp,
            awbSubmittedAt:         0,
            confirmations:          0,
            flightNumber:           flightNumber,
            origin:                 origin,
            destination:            destination,
            cargoDescription:       cargoDesc,
            forwarderARaiseDispute: false,
            forwarderBRaiseDispute: false
        });

        allAWBNumbers.push(awbNumber);
        totalFeesCollected += fee;

        emit ShipmentCreated(awbNumber, forwarderA, msg.sender, amount - fee, flightNumber, origin, destination);
    }

    /**
     * @notice Step 2: Forwarder A submits the e-AWB document hash.
     */
    function submitAWB(string calldata awbNumber, bytes32 docHash)
        external
        shipmentExists(awbNumber)
    {
        Shipment storage s = shipments[awbNumber];
        require(msg.sender == s.forwarderA, "Only Forwarder A can submit AWB");
        require(s.status == ShipmentStatus.PENDING, "Invalid status");
        require(docHash != bytes32(0), "Invalid document hash");

        s.awbDocHash     = docHash;
        s.status         = ShipmentStatus.AWB_SUBMITTED;
        s.awbSubmittedAt = block.timestamp;

        emit AWBSubmitted(awbNumber, docHash, msg.sender);
    }

    /**
     * @notice Step 3: An authorized oracle attests RCF (cargo Received from Flight).
     * @dev Payment auto-releases once `requiredConfirmations` distinct oracles have attested.
     *      Each oracle may attest at most once per shipment.
     */
    function attestRCF(string calldata awbNumber)
        external
        onlyOracle
        shipmentExists(awbNumber)
        nonReentrant
    {
        Shipment storage s = shipments[awbNumber];
        require(
            s.status == ShipmentStatus.AWB_SUBMITTED || s.status == ShipmentStatus.PENDING,
            "Invalid status for RCF"
        );
        require(!hasAttested[awbNumber][msg.sender], "Oracle already attested");

        hasAttested[awbNumber][msg.sender] = true;
        s.confirmations += 1;

        emit RCFAttested(awbNumber, msg.sender, s.confirmations, requiredConfirmations);

        if (s.confirmations >= requiredConfirmations) {
            s.status = ShipmentStatus.RCF_CONFIRMED;
            emit RCFConfirmed(awbNumber);
            _credit(awbNumber);
        }
    }

    /**
     * @notice Forwarder B may confirm receipt manually (off-oracle path).
     */
    function confirmByForwarderB(string calldata awbNumber)
        external
        shipmentExists(awbNumber)
        nonReentrant
    {
        Shipment storage s = shipments[awbNumber];
        require(msg.sender == s.forwarderB, "Only Forwarder B can confirm");
        require(s.status == ShipmentStatus.AWB_SUBMITTED, "AWB not yet submitted");

        s.status = ShipmentStatus.RCF_CONFIRMED;
        emit RCFConfirmed(awbNumber);
        _credit(awbNumber);
    }

    /**
     * @notice Forwarder B reclaims escrow after timeout if AWB was never submitted.
     */
    function claimTimeout(string calldata awbNumber)
        external
        shipmentExists(awbNumber)
        nonReentrant
    {
        Shipment storage s = shipments[awbNumber];
        require(msg.sender == s.forwarderB, "Only Forwarder B can claim timeout");
        require(s.status == ShipmentStatus.PENDING, "AWB already submitted");
        require(block.timestamp >= s.createdAt + TIMEOUT_PERIOD, "Timeout not reached");

        s.status = ShipmentStatus.REFUNDED;
        uint256 refund = s.amount + s.platformFee;
        totalFeesCollected -= s.platformFee;

        pendingWithdrawals[s.forwarderB] += refund;
        emit Refunded(awbNumber, s.forwarderB, refund);
    }

    // ── Disputes ───────────────────────────────────────────────────────────────
    function raiseDispute(string calldata awbNumber) external shipmentExists(awbNumber) {
        Shipment storage s = shipments[awbNumber];
        require(msg.sender == s.forwarderA || msg.sender == s.forwarderB, "Not a party");
        require(
            s.status == ShipmentStatus.PENDING || s.status == ShipmentStatus.AWB_SUBMITTED,
            "Cannot dispute at this stage"
        );

        if (msg.sender == s.forwarderA) s.forwarderARaiseDispute = true;
        else s.forwarderBRaiseDispute = true;

        s.status = ShipmentStatus.DISPUTED;
        emit DisputeRaised(awbNumber, msg.sender);
    }

    /**
     * @notice Arbiter (multisig/DAO/Kleros) resolves a dispute and awards the escrow.
     */
    function resolveDispute(string calldata awbNumber, address winner)
        external
        onlyArbiter
        shipmentExists(awbNumber)
        nonReentrant
    {
        Shipment storage s = shipments[awbNumber];
        require(s.status == ShipmentStatus.DISPUTED, "Not under dispute");
        require(winner == s.forwarderA || winner == s.forwarderB, "Winner must be a party");

        uint256 payout;
        if (winner == s.forwarderA) {
            s.status = ShipmentStatus.COMPLETED;
            payout = s.amount;                         // fee retained by platform
        } else {
            s.status = ShipmentStatus.REFUNDED;
            payout = s.amount + s.platformFee;         // fee returned with refund
            totalFeesCollected -= s.platformFee;
        }

        pendingWithdrawals[winner] += payout;
        emit DisputeResolved(awbNumber, winner, payout);
    }

    // ── Withdrawals (pull-over-push) ───────────────────────────────────────────
    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        require(amount > 0, "Nothing to withdraw");
        pendingWithdrawals[msg.sender] = 0;            // effects before interaction
        paymentToken.safeTransfer(msg.sender, amount);
        emit Withdrawal(msg.sender, amount);
    }

    function withdrawFees() external onlyOwner nonReentrant {
        uint256 amount = totalFeesCollected;
        require(amount > 0, "No fees");
        totalFeesCollected = 0;
        paymentToken.safeTransfer(owner(), amount);
        emit Withdrawal(owner(), amount);
    }

    // ── Admin: oracle set & threshold ──────────────────────────────────────────
    function setOracle(address oracle, bool authorized) external onlyOwner {
        require(oracle != address(0), "oracle=0");
        if (authorized && !oracles[oracle]) {
            oracles[oracle] = true;
            oracleCount += 1;
        } else if (!authorized && oracles[oracle]) {
            require(oracleCount > 1, "Need >=1 oracle");
            oracles[oracle] = false;
            oracleCount -= 1;
            if (requiredConfirmations > oracleCount) {
                requiredConfirmations = oracleCount;
                emit RequiredConfirmationsUpdated(requiredConfirmations);
            }
        }
        emit OracleUpdated(oracle, authorized);
    }

    function setRequiredConfirmations(uint256 m) external onlyOwner {
        require(m >= 1 && m <= oracleCount, "1 <= M <= N");
        requiredConfirmations = m;
        emit RequiredConfirmationsUpdated(m);
    }

    function setArbiter(address _arbiter) external onlyOwner {
        require(_arbiter != address(0), "arbiter=0");
        arbiter = _arbiter;
        emit ArbiterUpdated(_arbiter);
    }

    // ── Views ──────────────────────────────────────────────────────────────────
    function getShipment(string calldata awbNumber) external view returns (Shipment memory) {
        return shipments[awbNumber];
    }

    function getAllShipments() external view returns (string[] memory) {
        return allAWBNumbers;
    }

    function getShipmentCount() external view returns (uint256) {
        return allAWBNumbers.length;
    }

    function getAttestation(string calldata awbNumber)
        external
        view
        returns (uint256 confirmations, uint256 required)
    {
        return (shipments[awbNumber].confirmations, requiredConfirmations);
    }

    // ── Internal ───────────────────────────────────────────────────────────────
    function _credit(string memory awbNumber) internal {
        Shipment storage s = shipments[awbNumber];
        s.status = ShipmentStatus.COMPLETED;
        pendingWithdrawals[s.forwarderA] += s.amount;
        emit PaymentReleased(awbNumber, s.forwarderA, s.amount);
    }
}
