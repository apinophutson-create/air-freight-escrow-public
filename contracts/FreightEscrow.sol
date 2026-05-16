// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title FreightEscrow
 * @notice Blockchain-Based Escrow and Release System for Air Freight
 *
 * Flow:
 *  1. Forwarder B (Singapore) calls createShipment() and deposits ETH
 *  2. Forwarder A (Thailand) sees locked funds, uploads AWB hash via submitAWB()
 *  3. Oracle calls confirmRCF() when e-AWB reaches "Received from Flight" status
 *  4. Smart Contract auto-releases ETH to Forwarder A
 *
 *  Dispute: Either party can raise a dispute; owner (platform) arbitrates.
 *  Timeout: If no action within TIMEOUT_PERIOD, Forwarder B can reclaim funds.
 */
contract FreightEscrow is ReentrancyGuard, Ownable {

    // ── Constants ──────────────────────────────────────────────────────────────
    uint256 public constant TIMEOUT_PERIOD = 7 days;
    uint256 public constant PLATFORM_FEE_BPS = 50; // 0.5%

    // ── Enums ──────────────────────────────────────────────────────────────────
    enum ShipmentStatus {
        PENDING,    // Funds locked, waiting for AWB
        AWB_SUBMITTED, // AWB hash uploaded by Forwarder A
        RCF_CONFIRMED, // Oracle confirmed cargo received at destination
        COMPLETED,  // Payment released to Forwarder A
        REFUNDED,   // Funds returned to Forwarder B
        DISPUTED    // Under dispute resolution
    }

    // ── Structs ────────────────────────────────────────────────────────────────
    struct Shipment {
        string  awbNumber;        // Air Waybill number e.g. "TG-12345678"
        address forwarderA;       // Thailand origin forwarder (payee)
        address forwarderB;       // Singapore destination forwarder (payer)
        uint256 amount;           // ETH locked in escrow
        uint256 platformFee;      // Platform fee (0.5%)
        bytes32 awbDocHash;       // keccak256 hash of AWB document
        ShipmentStatus status;
        uint256 createdAt;
        uint256 awbSubmittedAt;
        string  flightNumber;
        string  origin;           // e.g. "BKK"
        string  destination;      // e.g. "SIN"
        string  cargoDescription;
        bool    forwarderARaiseDispute;
        bool    forwarderBRaiseDispute;
    }

    // ── State ──────────────────────────────────────────────────────────────────
    mapping(string => Shipment) public shipments;  // awbNumber => Shipment
    mapping(address => bool)    public oracles;    // authorized oracle addresses
    string[] public allAWBNumbers;
    uint256  public totalFeesCollected;

    // ── Events ─────────────────────────────────────────────────────────────────
    event ShipmentCreated(
        string indexed awbNumber,
        address indexed forwarderA,
        address indexed forwarderB,
        uint256 amount,
        string flightNumber,
        string origin,
        string destination
    );
    event AWBSubmitted(
        string indexed awbNumber,
        bytes32 awbDocHash,
        address submittedBy
    );
    event RCFConfirmed(
        string indexed awbNumber,
        address confirmedBy
    );
    event PaymentReleased(
        string indexed awbNumber,
        address indexed forwarderA,
        uint256 amount
    );
    event Refunded(
        string indexed awbNumber,
        address indexed forwarderB,
        uint256 amount
    );
    event DisputeRaised(
        string indexed awbNumber,
        address raisedBy
    );
    event DisputeResolved(
        string indexed awbNumber,
        address winner,
        uint256 amount
    );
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
    constructor() Ownable(msg.sender) {
        oracles[msg.sender] = true; // Owner is default oracle
    }

    // ── Core Functions ─────────────────────────────────────────────────────────

    /**
     * @notice Step 1: Forwarder B locks funds in escrow
     * @param awbNumber     Unique Air Waybill number
     * @param forwarderA    Wallet address of Forwarder A (Thailand)
     * @param flightNumber  Flight number e.g. "TG401"
     * @param origin        Origin airport IATA code e.g. "BKK"
     * @param destination   Destination airport IATA code e.g. "SIN"
     * @param cargoDesc     Short cargo description
     */
    function createShipment(
        string calldata awbNumber,
        address forwarderA,
        string calldata flightNumber,
        string calldata origin,
        string calldata destination,
        string calldata cargoDesc
    ) external payable nonReentrant {
        require(msg.value > 0, "Must deposit funds");
        require(forwarderA != address(0), "Invalid forwarder A address");
        require(forwarderA != msg.sender, "Cannot be own counterparty");
        require(shipments[awbNumber].forwarderB == address(0), "AWB already exists");
        require(bytes(awbNumber).length > 0, "AWB number required");

        uint256 fee = (msg.value * PLATFORM_FEE_BPS) / 10000;

        shipments[awbNumber] = Shipment({
            awbNumber:              awbNumber,
            forwarderA:             forwarderA,
            forwarderB:             msg.sender,
            amount:                 msg.value - fee,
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

        emit ShipmentCreated(awbNumber, forwarderA, msg.sender, msg.value - fee, flightNumber, origin, destination);
    }

    /**
     * @notice Step 2: Forwarder A submits the AWB document hash
     * @param awbNumber  Air Waybill number
     * @param docHash    keccak256 hash of the AWB document
     */
    function submitAWB(
        string calldata awbNumber,
        bytes32 docHash
    ) external shipmentExists(awbNumber) {
        Shipment storage s = shipments[awbNumber];
        require(msg.sender == s.forwarderA, "Only Forwarder A can submit AWB");
        require(s.status == ShipmentStatus.PENDING, "Invalid status");
        require(docHash != bytes32(0), "Invalid document hash");

        s.awbDocHash = docHash;
        s.status = ShipmentStatus.AWB_SUBMITTED;
        s.awbSubmittedAt = block.timestamp;

        emit AWBSubmitted(awbNumber, docHash, msg.sender);
    }

    /**
     * @notice Step 3: Oracle confirms RCF (Received from Flight) status
     * @param awbNumber  Air Waybill number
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
     * @notice Forwarder B manually confirms AWB receipt (alternative to Oracle)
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
     * @notice Forwarder B reclaims funds after timeout if AWB never submitted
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
        totalFeesCollected -= s.platformFee;

        (bool success, ) = payable(s.forwarderB).call{value: refundAmount}("");
        require(success, "Refund transfer failed");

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
        else s.forwarderBRaiseDispute = true;

        s.status = ShipmentStatus.DISPUTED;
        emit DisputeRaised(awbNumber, msg.sender);
    }

    /**
     * @notice Owner resolves dispute and awards funds
     * @param winner  Address of winning party
     */
    function resolveDispute(
        string calldata awbNumber,
        address winner
    ) external onlyOwner shipmentExists(awbNumber) nonReentrant {
        Shipment storage s = shipments[awbNumber];
        require(s.status == ShipmentStatus.DISPUTED, "Not under dispute");
        require(winner == s.forwarderA || winner == s.forwarderB, "Winner must be a party");

        uint256 payout;
        if (winner == s.forwarderA) {
            s.status = ShipmentStatus.COMPLETED;
            payout = s.amount;
        } else {
            s.status = ShipmentStatus.REFUNDED;
            payout = s.amount + s.platformFee;
            totalFeesCollected -= s.platformFee;
        }

        (bool success, ) = payable(winner).call{value: payout}("");
        require(success, "Payout transfer failed");

        emit DisputeResolved(awbNumber, winner, payout);
    }

    /**
     * @notice Owner withdraws collected platform fees
     */
    function withdrawFees() external onlyOwner nonReentrant {
        uint256 amount = totalFeesCollected;
        require(amount > 0, "No fees to withdraw");
        totalFeesCollected = 0;
        (bool success, ) = payable(owner()).call{value: amount}("");
        require(success, "Fee withdrawal failed");
    }

    // ── View Functions ─────────────────────────────────────────────────────────

    function getShipment(string calldata awbNumber)
        external
        view
        returns (Shipment memory)
    {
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

        (bool success, ) = payable(s.forwarderA).call{value: s.amount}("");
        require(success, "Payment transfer failed");

        emit PaymentReleased(awbNumber, s.forwarderA, s.amount);
    }

    // ── Oracle Management ──────────────────────────────────────────────────────

    function setOracle(address oracle, bool authorized) external onlyOwner {
        oracles[oracle] = authorized;
        emit OracleUpdated(oracle, authorized);
    }

    receive() external payable {}
}
