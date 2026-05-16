// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title FreightEscrowToken
 * @notice ERC20 stablecoin version ของ FreightEscrow
 *
 * ความแตกต่างจาก FreightEscrow.sol (ETH version):
 * - ใช้ ERC20 token (เช่น USDC) แทน native ETH
 * - Forwarder B ต้อง approve contract ก่อน แล้วค่อย createShipment
 * - ใช้ SafeERC20 ป้องกัน token ที่ไม่ return bool
 *
 * Flow ฝั่ง Forwarder B:
 *   1. token.approve(escrowAddress, amount)  ← อนุญาต contract ดึงเงิน
 *   2. escrow.createShipment(awb, ...)       ← contract ดึงเงินเข้า escrow
 */
contract FreightEscrowToken is ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    // ── Constants ──────────────────────────────────────────────────────────────
    uint256 public constant TIMEOUT_PERIOD   = 7 days;
    uint256 public constant PLATFORM_FEE_BPS = 50; // 0.5%

    // ── Immutable ──────────────────────────────────────────────────────────────
    IERC20 public immutable token; // stablecoin address (e.g. mUSDC)

    // ── Enums ──────────────────────────────────────────────────────────────────
    enum ShipmentStatus {
        PENDING,
        AWB_SUBMITTED,
        RCF_CONFIRMED,
        COMPLETED,
        REFUNDED,
        DISPUTED
    }

    // ── Structs ────────────────────────────────────────────────────────────────
    struct Shipment {
        string  awbNumber;
        address forwarderA;
        address forwarderB;
        uint256 amount;           // tokens locked (after fee)
        uint256 platformFee;
        bytes32 awbDocHash;
        ShipmentStatus status;
        uint256 createdAt;
        uint256 awbSubmittedAt;
        string  flightNumber;
        string  origin;
        string  destination;
        string  cargoDescription;
        bool    forwarderARaiseDispute;
        bool    forwarderBRaiseDispute;
    }

    // ── State ──────────────────────────────────────────────────────────────────
    mapping(string => Shipment) public shipments;
    mapping(address => bool)    public oracles;
    string[] public allAWBNumbers;
    uint256  public totalFeesCollected;

    // ── Events ─────────────────────────────────────────────────────────────────
    event ShipmentCreated(
        string  indexed awbNumber,
        address indexed forwarderA,
        address indexed forwarderB,
        uint256 amount,
        address token,
        string  flightNumber,
        string  origin,
        string  destination
    );
    event AWBSubmitted(string indexed awbNumber, bytes32 awbDocHash, address submittedBy);
    event RCFConfirmed(string indexed awbNumber, address confirmedBy);
    event PaymentReleased(string indexed awbNumber, address indexed forwarderA, uint256 amount);
    event Refunded(string indexed awbNumber, address indexed forwarderB, uint256 amount);
    event DisputeRaised(string indexed awbNumber, address raisedBy);
    event DisputeResolved(string indexed awbNumber, address winner, uint256 amount);
    event OracleUpdated(address oracle, bool authorized);

    // ── Modifiers ──────────────────────────────────────────────────────────────
    modifier onlyOracle() {
        require(oracles[msg.sender], "Not authorized oracle");
        _;
    }

    modifier shipmentExists(string calldata awbNumber) {
        require(shipments[awbNumber].forwarderB != address(0), "Shipment not found");
        _;
    }

    // ── Constructor ────────────────────────────────────────────────────────────
    constructor(address _token) Ownable(msg.sender) {
        require(_token != address(0), "Invalid token address");
        token = IERC20(_token);
        oracles[msg.sender] = true;
    }

    // ── Core Functions ─────────────────────────────────────────────────────────

    /**
     * @notice Step 1: Forwarder B locks ERC20 tokens in escrow
     *
     * Pre-condition: msg.sender must have called token.approve(address(this), amount)
     *
     * @param awbNumber  Unique Air Waybill number
     * @param forwarderA Wallet address of Forwarder A (payee)
     * @param amount     Token amount to lock (in token decimals, e.g. 100e6 for 100 USDC)
     */
    function createShipment(
        string  calldata awbNumber,
        address forwarderA,
        string  calldata flightNumber,
        string  calldata origin,
        string  calldata destination,
        string  calldata cargoDesc,
        uint256 amount
    ) external nonReentrant {
        require(amount > 0, "Must deposit tokens");
        require(forwarderA != address(0), "Invalid forwarder A address");
        require(forwarderA != msg.sender, "Cannot be own counterparty");
        require(shipments[awbNumber].forwarderB == address(0), "AWB already exists");
        require(bytes(awbNumber).length > 0, "AWB number required");

        uint256 fee          = (amount * PLATFORM_FEE_BPS) / 10000;
        uint256 escrowAmount = amount - fee;

        // Pull tokens from Forwarder B — requires prior approve()
        token.safeTransferFrom(msg.sender, address(this), amount);

        shipments[awbNumber] = Shipment({
            awbNumber:              awbNumber,
            forwarderA:             forwarderA,
            forwarderB:             msg.sender,
            amount:                 escrowAmount,
            platformFee:            fee,
            awbDocHash:             bytes32(0),
            status:                 ShipmentStatus.PENDING,
            createdAt:              block.timestamp,
            awbSubmittedAt:         0,
            flightNumber:           flightNumber,
            origin:                 origin,
            destination:            destination,
            cargoDescription:       cargoDesc,
            forwarderARaiseDispute: false,
            forwarderBRaiseDispute: false
        });

        allAWBNumbers.push(awbNumber);
        totalFeesCollected += fee;

        emit ShipmentCreated(
            awbNumber, forwarderA, msg.sender,
            escrowAmount, address(token),
            flightNumber, origin, destination
        );
    }

    /**
     * @notice Step 2: Forwarder A submits AWB document hash
     */
    function submitAWB(
        string  calldata awbNumber,
        bytes32 docHash
    ) external shipmentExists(awbNumber) {
        Shipment storage s = shipments[awbNumber];
        require(msg.sender == s.forwarderA, "Only Forwarder A can submit AWB");
        require(s.status == ShipmentStatus.PENDING, "Invalid status");
        require(docHash != bytes32(0), "Invalid document hash");

        s.awbDocHash      = docHash;
        s.status          = ShipmentStatus.AWB_SUBMITTED;
        s.awbSubmittedAt  = block.timestamp;

        emit AWBSubmitted(awbNumber, docHash, msg.sender);
    }

    /**
     * @notice Step 3: Oracle confirms RCF — auto-releases tokens to Forwarder A
     */
    function confirmRCF(
        string calldata awbNumber
    ) external onlyOracle shipmentExists(awbNumber) nonReentrant {
        Shipment storage s = shipments[awbNumber];
        require(
            s.status == ShipmentStatus.AWB_SUBMITTED || s.status == ShipmentStatus.PENDING,
            "Invalid status for RCF confirmation"
        );
        require(s.status != ShipmentStatus.DISPUTED, "Under dispute");

        s.status = ShipmentStatus.RCF_CONFIRMED;
        emit RCFConfirmed(awbNumber, msg.sender);

        _releasePayment(awbNumber);
    }

    /**
     * @notice Forwarder B manually confirms receipt (alternative to oracle)
     */
    function confirmByForwarderB(
        string calldata awbNumber
    ) external shipmentExists(awbNumber) nonReentrant {
        Shipment storage s = shipments[awbNumber];
        require(msg.sender == s.forwarderB, "Only Forwarder B can confirm");
        require(s.status == ShipmentStatus.AWB_SUBMITTED, "AWB not yet submitted");
        require(s.status != ShipmentStatus.DISPUTED, "Under dispute");

        s.status = ShipmentStatus.RCF_CONFIRMED;
        emit RCFConfirmed(awbNumber, msg.sender);

        _releasePayment(awbNumber);
    }

    /**
     * @notice Forwarder B reclaims tokens after 7-day timeout
     */
    function claimTimeout(
        string calldata awbNumber
    ) external shipmentExists(awbNumber) nonReentrant {
        Shipment storage s = shipments[awbNumber];
        require(msg.sender == s.forwarderB, "Only Forwarder B can claim timeout");
        require(s.status == ShipmentStatus.PENDING, "AWB already submitted");
        require(block.timestamp >= s.createdAt + TIMEOUT_PERIOD, "Timeout period not reached");

        s.status = ShipmentStatus.REFUNDED;
        uint256 refundAmount = s.amount + s.platformFee;
        totalFeesCollected  -= s.platformFee;

        token.safeTransfer(s.forwarderB, refundAmount);

        emit Refunded(awbNumber, s.forwarderB, refundAmount);
    }

    /**
     * @notice Either party raises a dispute
     */
    function raiseDispute(
        string calldata awbNumber
    ) external shipmentExists(awbNumber) {
        Shipment storage s = shipments[awbNumber];
        require(
            msg.sender == s.forwarderA || msg.sender == s.forwarderB,
            "Not a party to this shipment"
        );
        require(
            s.status == ShipmentStatus.PENDING || s.status == ShipmentStatus.AWB_SUBMITTED,
            "Cannot dispute at this stage"
        );

        if (msg.sender == s.forwarderA) s.forwarderARaiseDispute = true;
        else                             s.forwarderBRaiseDispute = true;

        s.status = ShipmentStatus.DISPUTED;
        emit DisputeRaised(awbNumber, msg.sender);
    }

    /**
     * @notice Owner resolves dispute and transfers tokens to winner
     */
    function resolveDispute(
        string  calldata awbNumber,
        address winner
    ) external onlyOwner shipmentExists(awbNumber) nonReentrant {
        Shipment storage s = shipments[awbNumber];
        require(s.status == ShipmentStatus.DISPUTED, "Not under dispute");
        require(winner == s.forwarderA || winner == s.forwarderB, "Winner must be a party");

        uint256 payout;
        if (winner == s.forwarderA) {
            s.status = ShipmentStatus.COMPLETED;
            payout   = s.amount;
        } else {
            s.status             = ShipmentStatus.REFUNDED;
            payout               = s.amount + s.platformFee;
            totalFeesCollected  -= s.platformFee;
        }

        token.safeTransfer(winner, payout);

        emit DisputeResolved(awbNumber, winner, payout);
    }

    /**
     * @notice Owner withdraws collected platform fees (in tokens)
     */
    function withdrawFees() external onlyOwner nonReentrant {
        uint256 amount = totalFeesCollected;
        require(amount > 0, "No fees to withdraw");
        totalFeesCollected = 0;
        token.safeTransfer(owner(), amount);
    }

    // ── View Functions ─────────────────────────────────────────────────────────

    function getShipment(string calldata awbNumber) external view returns (Shipment memory) {
        return shipments[awbNumber];
    }

    function getAllShipments() external view returns (string[] memory) {
        return allAWBNumbers;
    }

    function getShipmentCount() external view returns (uint256) {
        return allAWBNumbers.length;
    }

    // ── Internal ───────────────────────────────────────────────────────────────

    function _releasePayment(string memory awbNumber) internal {
        Shipment storage s = shipments[awbNumber];
        s.status = ShipmentStatus.COMPLETED;

        token.safeTransfer(s.forwarderA, s.amount);

        emit PaymentReleased(awbNumber, s.forwarderA, s.amount);
    }

    // ── Oracle Management ──────────────────────────────────────────────────────

    function setOracle(address oracle, bool authorized) external onlyOwner {
        oracles[oracle] = authorized;
        emit OracleUpdated(oracle, authorized);
    }
}
