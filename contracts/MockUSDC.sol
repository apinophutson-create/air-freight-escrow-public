// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title MockUSDC
 * @notice ERC20 stablecoin สำหรับ testing — จำลอง USDC บน Sepolia
 *
 * ใช้ decimals = 6 เหมือน USDC จริง
 * Owner mint ได้เพิ่ม, ใครก็ขอ faucet ได้
 */
contract MockUSDC is ERC20, Ownable {
    uint8 private constant DECIMALS = 6;
    uint256 public constant FAUCET_AMOUNT = 10_000 * 10 ** 6; // 10,000 mUSDC per request

    mapping(address => uint256) public lastFaucetTime;
    uint256 public constant FAUCET_COOLDOWN = 1 days;

    constructor() ERC20("Mock USDC", "mUSDC") Ownable(msg.sender) {
        // mint 1M tokens to deployer
        _mint(msg.sender, 1_000_000 * 10 ** 6);
    }

    function decimals() public pure override returns (uint8) {
        return DECIMALS;
    }

    // Owner mint ได้ไม่จำกัด (for testing)
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    // ใครก็ขอได้ แต่มี cooldown 1 วัน
    function faucet() external {
        require(
            block.timestamp >= lastFaucetTime[msg.sender] + FAUCET_COOLDOWN,
            "Faucet cooldown: wait 24 hours"
        );
        lastFaucetTime[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
    }
}
