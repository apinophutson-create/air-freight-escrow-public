// The DEPLOYED FreightEscrowV2 exercised against non-18-decimal and non-standard settlement tokens
// (review comments #3 and #10 of the v5 review). The contract is not modified; only the token
// passed to its constructor changes.
//
// Data rationale: boundary amounts for a 6-decimal token — 1 unit (smallest), 199 (largest with a
// zero fee at 50 bps), 200 (first unit of fee), 1,000.000001 (non-round) and USD 250,000 (top of
// the assumed SME range). A token that burns 1% on transfer stands in for fee-on-transfer tokens.
const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("FreightEscrowV2 — settlement-token behaviour", function () {
  let owner, A, B;
  beforeEach(async () => { [owner, A, B] = await ethers.getSigners(); });

  describe("6-decimal token (USDC precision)", () => {
    let token, escrow;
    beforeEach(async () => {
      token = await (await ethers.getContractFactory("MockUSDC")).deploy();
      escrow = await (await ethers.getContractFactory("FreightEscrowV2")).deploy(await token.getAddress());
      await token.mint(B.address, 10n ** 12n);
      await token.connect(B).approve(await escrow.getAddress(), ethers.MaxUint256);
    });
    for (const amt of [1n, 199n, 200n, 1_000_000_001n, 250_000_000_000n]) {
      it(`amount ${amt}: fee truncates in the payee's favour, net + fee = amount, error < 1 unit`, async () => {
        const awb = "D6-" + amt;
        await escrow.connect(B).createShipment(awb, A.address, "TG401", "BKK", "SIN", "c", amt);
        const s = await escrow.getShipment(awb);
        expect(s.platformFee).to.equal((amt * 50n) / 10000n);
        expect(s.amount + s.platformFee).to.equal(amt);
        expect(amt * 50n - s.platformFee * 10000n).to.be.lessThan(10000n);
        await escrow.connect(A).submitAWB(awb, ethers.id("doc"));
        await escrow.connect(owner).attestRCF(awb);
        expect(await escrow.pendingWithdrawals(A.address)).to.equal(s.amount);
      });
    }
  });

  it("fee-on-transfer token: V2 records more than it receives, so the escrow is under-collateralised", async () => {
    const fot = await (await ethers.getContractFactory("FeeOnTransferToken")).deploy();
    const escrow = await (await ethers.getContractFactory("FreightEscrowV2")).deploy(await fot.getAddress());
    const amount = 1_000_000_000n;                       // 1,000 units at 6 decimals
    await fot.transfer(B.address, amount * 2n);
    await fot.connect(B).approve(await escrow.getAddress(), ethers.MaxUint256);
    await escrow.connect(B).createShipment("FOT-1", A.address, "TG401", "BKK", "SIN", "c", amount);
    const s = await escrow.getShipment("FOT-1");
    const held = await fot.balanceOf(await escrow.getAddress());
    expect(s.amount + s.platformFee).to.equal(amount);  // recorded liability
    expect(held).to.equal(amount - amount / 100n);      // actually received: 1% short
  });
});
