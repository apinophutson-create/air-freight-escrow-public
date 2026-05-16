// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title EscrowVault
 * @notice ERC4626-compliant vault สำหรับ idle escrow funds
 *
 * ────────────────────────────────────────────────────────────────
 * แนวคิด (ERC4626):
 *   แทนที่จะ lock tokens ไว้เฉยๆ ใน escrow contract
 *   ให้ deposit เข้า vault → vault นำไป earn yield ใน Aave/Compound
 *   เมื่อ Oracle confirm RCF → withdraw จาก vault → โอนให้ Forwarder A
 *   Forwarder A ได้ทั้ง (ต้นเงิน + yield ที่ได้ระหว่างรอ)
 *
 * ERC4626 Standard:
 *   deposit(assets, receiver) → mint shares
 *   redeem(shares, receiver, owner) → burn shares + return assets
 *   shares:assets ratio เพิ่มขึ้นเมื่อ vault earn yield
 * ────────────────────────────────────────────────────────────────
 *
 * ใน demo นี้: vault เก็บ tokens ตรงๆ (ไม่มี yield จริง)
 * Production: override _deposit/_withdraw เพื่อ route ไป Aave
 */
contract EscrowVault is ERC4626, Ownable {

    uint256 public totalYieldSimulated;

    event YieldSimulated(uint256 amount, uint256 newTotalAssets);

    constructor(IERC20 _underlyingToken)
        ERC20("Freight Escrow Vault Share", "fesVault")
        ERC4626(_underlyingToken)
        Ownable(msg.sender)
    {}

    // ── ERC4626 Core (inherited — works out of the box) ────────────────────────
    //
    // deposit(assets, receiver)         → pull tokens, mint shares to receiver
    // mint(shares, receiver)            → pull exact tokens needed, mint shares
    // withdraw(assets, receiver, owner) → burn shares, push assets to receiver
    // redeem(shares, receiver, owner)   → burn shares, push assets to receiver
    //
    // totalAssets() → IERC20(asset()).balanceOf(address(this))   [OZ default]
    // convertToShares(assets) → assets * totalSupply / totalAssets
    // convertToAssets(shares) → shares * totalAssets / totalSupply
    //
    // ── Production: override _deposit to route to Aave ────────────────────────
    //
    // function _deposit(address caller, address receiver, uint256 assets, uint256 shares) internal override {
    //     IERC20(asset()).safeTransferFrom(caller, address(this), assets);
    //     IAaveV3Pool(AAVE_POOL).supply(asset(), assets, address(this), 0);
    //     _mint(receiver, shares);
    //     emit Deposit(caller, receiver, assets, shares);
    // }
    //
    // function totalAssets() public view override returns (uint256) {
    //     // อ่านยอดจาก Aave แทน balanceOf
    //     return IAToken(AAVE_ATOKEN).balanceOf(address(this));
    // }

    // ── Yield Simulation (demo only) ───────────────────────────────────────────

    /**
     * @notice อัด yield เข้า vault โดยตรง (demo)
     * Production: yield มาจาก Aave/Compound โดยอัตโนมัติผ่าน rebasing aToken
     *
     * Effect: totalAssets() สูงขึ้น → convertToAssets(shares) สูงขึ้น
     *         → ทุกคนที่ถือ shares ได้ yield ตามสัดส่วน
     */
    function simulateYield(uint256 amount) external onlyOwner {
        IERC20(asset()).transferFrom(msg.sender, address(this), amount);
        totalYieldSimulated += amount;
        emit YieldSimulated(amount, totalAssets());
    }

    // ── View ──────────────────────────────────────────────────────────────────

    /**
     * @notice ราคา 1 share (ใน asset tokens)
     * เพิ่มขึ้นเมื่อมี yield เข้า vault
     */
    function pricePerShare() external view returns (uint256) {
        uint256 supply = totalSupply();
        if (supply == 0) return 10 ** decimals();
        return (totalAssets() * 10 ** decimals()) / supply;
    }
}
