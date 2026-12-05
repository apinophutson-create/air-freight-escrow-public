// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title MockUSDC (mUSDC)
 * @notice Testnet settlement token for FreightEscrowV3. Replaces the CGX ("CargoX") label, which
 *         collides with a commercial e-document platform, and uses 6 decimals so that the escrow's
 *         integer-division fee arithmetic is exercised at the same precision as production USDC.
 */
contract MockUSDC is ERC20, Ownable {
    uint8   private constant DECIMALS        = 6;
    uint256 public  constant FAUCET_AMOUNT   = 10_000 * 10 ** 6;   // 10,000 mUSDC
    uint256 public  constant FAUCET_COOLDOWN = 1 days;

    mapping(address => uint256) public lastFaucetTime;

    constructor() ERC20("Mock USD Coin", "mUSDC") Ownable(msg.sender) {
        _mint(msg.sender, 1_000_000 * 10 ** 6);
    }

    function decimals() public pure override returns (uint8) {
        return DECIMALS;
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    function faucet() external {
        require(
            lastFaucetTime[msg.sender] == 0 || block.timestamp >= lastFaucetTime[msg.sender] + FAUCET_COOLDOWN,
            "Faucet cooldown: wait 24 hours"
        );
        lastFaucetTime[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
    }
}
