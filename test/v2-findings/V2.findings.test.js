// Reproduces defects in the DEPLOYED FreightEscrowV2 that the original 22-test
// suite does not exercise. These tests are expected to PASS: each one asserts
// that the defect is present, so that the evidence is reproducible.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("FreightEscrowV2 — findings (defects reproduced)", function () {
  let token, escrow, owner, A, B, other;
  const AMOUNT = ethers.parseUnits("1000", 18);
  const FEE = (AMOUNT * 50n) / 10000n;

  beforeEach(async () => {
    [owner, A, B, other] = await ethers.getSigners();
    token = await (await ethers.getContractFactory("CargoX")).deploy();
    escrow = await (await ethers.getContractFactory("FreightEscrowV2")).deploy(await token.getAddress());
    await token.mint(B.address, ethers.parseUnits("100000", 18));
    await token.connect(B).approve(await escrow.getAddress(), ethers.MaxUint256);
  });

  const create = (awb = "AWB-1") =>
    escrow.connect(B).createShipment(awb, A.address, "TG401", "BKK", "SIN", "x", AMOUNT);

  it("F1: owner can withdraw the fee of an UNSETTLED shipment; the later refund then reverts (escrow stranded)", async () => {
    await create();
    await escrow.connect(owner).withdrawFees();               // fee of a still-pending shipment leaves the contract
    expect(await token.balanceOf(await escrow.getAddress())).to.equal(AMOUNT - FEE);
    await time.increase(7 * 24 * 3600 + 1);
    // totalFeesCollected (0) -= FEE  -> arithmetic underflow panic 0x11
    await expect(escrow.connect(B).claimTimeout("AWB-1")).to.be.revertedWithPanic(0x11);
  });

  it("F2: claimTimeout is restricted to Forwarder B (the manuscript describes it as permissionless)", async () => {
    await create();
    await time.increase(7 * 24 * 3600 + 1);
    await expect(escrow.connect(other).claimTimeout("AWB-1")).to.be.revertedWith("Only Forwarder B can claim timeout");
  });

  it("F3: the deadline is measured from fund lock, so a shipment that has not even flown is refundable after 7 days", async () => {
    await create();                                            // booked 10 days before departure
    await escrow.connect(A).submitAWB("AWB-1", ethers.id("e-AWB"));
    await time.increase(7 * 24 * 3600 + 1);                    // cargo still on the ground / in the air
    await expect(escrow.connect(B).claimTimeout("AWB-1")).to.emit(escrow, "Refunded");
  });

  it("F4: removing an oracle silently lowers M for shipments whose funds are already locked", async () => {
    const [, , , , o1, o2] = await ethers.getSigners();
    await escrow.setOracle(o1.address, true);
    await escrow.setOracle(o2.address, true);
    await escrow.setRequiredConfirmations(3);                 // 3-of-3 when B locks funds
    await create();
    await escrow.setOracle(o1.address, false);                // owner edits the set after lock
    await escrow.setOracle(o2.address, false);                // M is clamped to 1
    expect(await escrow.requiredConfirmations()).to.equal(1n);
    await expect(escrow.connect(owner).attestRCF("AWB-1")).to.emit(escrow, "PaymentReleased"); // owner alone releases
  });

  it("F5: the owner is the sole oracle at deployment (M = 1), so the owner alone can release any escrow", async () => {
    await create();
    await expect(escrow.connect(owner).attestRCF("AWB-1")).to.emit(escrow, "PaymentReleased");
  });

  it("F6: RCF can release funds while still PENDING, i.e. without any AWB hash ever being committed", async () => {
    await create();
    await escrow.connect(owner).attestRCF("AWB-1");
    const s = await escrow.getShipment("AWB-1");
    expect(s.status).to.equal(3n);              // COMPLETED
    expect(s.awbDocHash).to.equal(ethers.ZeroHash);
  });
});
