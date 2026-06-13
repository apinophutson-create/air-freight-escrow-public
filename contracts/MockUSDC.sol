// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title CargoX Token
 * @notice ERC20 token สำหรับระบบ Air Freight Escrow
 *
 * - ใช้ decimals = 18 มาตรฐาน ERC20
 * - Owner mint ได้ไม่จำกัด
 * - ใครก็ขอ faucet ได้ 10,000 CGX ต่อวัน
 */
contract CargoX is ERC20, Ownable {
    uint8 private constant DECIMALS = 18;
    uint256 public constant FAUCET_AMOUNT = 10_000 * 10 ** 18; // 10,000 CGX per request

    mapping(address => uint256) public lastFaucetTime;
    uint256 public constant FAUCET_COOLDOWN = 1 days;

    constructor() ERC20("CargoX", "CGX") Ownable(msg.sender) {
        // mint 1,000,000 CGX to deployer
        _mint(msg.sender, 1_000_000 * 10 ** 18);
    }

    function decimals() public pure override returns (uint8) {
        return DECIMALS;
    }

    // Owner mint ให้ใครก็ได้ไม่จำกัด
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    // ใครก็ขอ faucet ได้ แต่มี cooldown 1 วัน
    function faucet() external {
        require(
            block.timestamp >= lastFaucetTime[msg.sender] + FAUCET_COOLDOWN,
            "Faucet cooldown: wait 24 hours"
        );
        lastFaucetTime[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
    }
}
