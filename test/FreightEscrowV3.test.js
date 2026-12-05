const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

// Test data rationale
// - Settlement token: 6-decimal mUSDC, the precision of production USDC (review comment #3).
// - AMOUNT = 1,000 mUSDC: a typical SME air-freight charge for ~100 kg BKK→SIN general cargo
//   (order of USD 3–10/kg), so the fee is non-trivial (5 mUSDC) but no special case.
// - ETA = now + 2 days: the 1–2 day transit of the corridor plus a booking made a day ahead.
// - Oracle set N = 3, M = 2: the smallest configuration in which one faulty or withheld
//   attestor can neither release nor block funds (the contract enforces N >= M + 1).
describe("FreightEscrowV3", function () {
  let token, escrow;
  let owner, A, B, o1, o2, o3, o4, other;

  const AWB    = "TG-12345678";
  const FLIGHT = "TG401";
  const ORIGIN = "BKK";
  const DEST   = "SIN";
  const CARGO  = "Electronics - 100kg";
  const DEC    = 6;
  const AMOUNT = ethers.parseUnits("1000", DEC);
  const FEE    = (AMOUNT * 50n) / 10000n;
  const NET    = AMOUNT - FEE;
  const HOUR = 3600, DAY = 24 * HOUR;
  const PENDING_GRACE = 72 * HOUR, PERFORMED_GRACE = 7 * DAY, GOV_DELAY = 2 * DAY, GOV_EXPIRY = 7 * DAY;

  const S = { PENDING: 0n, AWB_SUBMITTED: 1n, RCF_CONFIRMED: 2n, COMPLETED: 3n, REFUNDED: 4n };

  let ETA;

  async function deploy(oracles, m) {
    const Escrow = await ethers.getContractFactory("FreightEscrowV3");
    return Escrow.deploy(await token.getAddress(), oracles, m);
  }

  beforeEach(async () => {
    [owner, A, B, o1, o2, o3, o4, other] = await ethers.getSigners();
    token = await (await ethers.getContractFactory("MockUSDC")).deploy();
    escrow = await deploy([o1.address, o2.address, o3.address], 2);
    await token.mint(B.address, ethers.parseUnits("1000000", DEC));   // covers the USD 250k boundary case
    await token.connect(B).approve(await escrow.getAddress(), ethers.MaxUint256);
    ETA = BigInt(await time.latest()) + BigInt(2 * DAY);
  });

  const hashDoc = (c) => ethers.keccak256(ethers.toUtf8Bytes(c));
  const create = (awb = AWB, amount = AMOUNT, eta = ETA) =>
    escrow.connect(B).createShipment(awb, A.address, FLIGHT, ORIGIN, DEST, CARGO, amount, eta);

  async function govSetOracle(addr, on) {
    await escrow.queueSetOracle(addr, on);
    await time.increase(GOV_DELAY);
    return escrow.setOracle(addr, on);
  }
  async function govSetM(m) {
    await escrow.queueSetRequiredConfirmations(m);
    await time.increase(GOV_DELAY);
    return escrow.setRequiredConfirmations(m);
  }
  async function liabilitiesMatchBalance() {
    expect(await token.balanceOf(await escrow.getAddress())).to.equal(await escrow.totalLiabilities());
  }

  // ── Deployment ─────────────────────────────────────────────────────────────
  describe("deployment", () => {
    it("seeds N oracles and M >= 2; the deployer is not an oracle", async () => {
      expect(await escrow.oracleCount()).to.equal(3);
      expect(await escrow.requiredConfirmations()).to.equal(2);
      expect(await escrow.isOracle(o1.address)).to.equal(true);
      expect(await escrow.isOracle(owner.address)).to.equal(false);
    });

    it("rejects M < 2, N < M + 1, duplicate, zero and owner oracles, zero token", async () => {
      await expect(deploy([o1.address, o2.address, o3.address], 1)).to.be.revertedWith("bad M");
      await expect(deploy([o1.address, o2.address], 2)).to.be.revertedWith("bad N");          // M = N
      await expect(deploy([o1.address, o2.address, o3.address], 3)).to.be.revertedWith("bad N");
      await expect(deploy([o1.address, o1.address, o2.address], 2)).to.be.revertedWith("duplicate oracle");
      await expect(deploy([o1.address, o2.address, ethers.ZeroAddress], 2)).to.be.revertedWith("oracle=0");
      await expect(deploy([owner.address, o1.address, o2.address], 2)).to.be.revertedWith("Owner cannot be oracle");
      const Escrow = await ethers.getContractFactory("FreightEscrowV3");
      await expect(Escrow.deploy(ethers.ZeroAddress, [o1.address, o2.address, o3.address], 2)).to.be.revertedWith("token=0");
    });
  });

  // ── createShipment ─────────────────────────────────────────────────────────
  describe("createShipment", () => {
    it("pulls tokens, records net/fee/eta/epoch/M, keeps the fee in escrow", async () => {
      await expect(create())
        .to.emit(escrow, "ShipmentCreated")
        .withArgs(AWB, AWB, A.address, B.address, NET, FEE, ETA, 1, 2, FLIGHT, ORIGIN, DEST, CARGO);
      const s = await escrow.getShipment(AWB);
      expect(s.status).to.equal(S.PENDING);
      expect(s.amount).to.equal(NET);
      expect(s.platformFee).to.equal(FEE);
      expect(s.eta).to.equal(ETA);
      expect(s.requiredAtCreation).to.equal(2);
      expect(await escrow.accruedFees()).to.equal(0);        // fee not yet earned
      expect(await escrow.totalEscrowed()).to.equal(AMOUNT);
      await liabilitiesMatchBalance();
    });

    it("rejects zero amount, self-counterparty, duplicate AWB, empty AWB", async () => {
      await expect(escrow.connect(B).createShipment(AWB, A.address, FLIGHT, ORIGIN, DEST, CARGO, 0, ETA))
        .to.be.revertedWith("Must deposit funds");
      await expect(escrow.connect(B).createShipment(AWB, B.address, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT, ETA))
        .to.be.revertedWith("Cannot be own counterparty");
      await expect(escrow.connect(B).createShipment("", A.address, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT, ETA))
        .to.be.revertedWith("AWB number required");
      await create();
      await expect(create()).to.be.revertedWith("AWB already exists");
    });

    it("rejects an ETA in the past or beyond MAX_ETA_LEAD (30 days)", async () => {
      const now = BigInt(await time.latest());
      await expect(create(AWB, AMOUNT, now)).to.be.revertedWith("ETA out of bounds");
      await expect(create(AWB, AMOUNT, now + BigInt(31 * DAY))).to.be.revertedWith("ETA out of bounds");
    });

    it("rejects a fee-on-transfer settlement token", async () => {
      const fot = await (await ethers.getContractFactory("FeeOnTransferToken")).deploy();
      const e2 = await (await ethers.getContractFactory("FreightEscrowV3"))
        .deploy(await fot.getAddress(), [o1.address, o2.address, o3.address], 2);
      await fot.transfer(B.address, AMOUNT * 2n);
      await fot.connect(B).approve(await e2.getAddress(), ethers.MaxUint256);
      await expect(e2.connect(B).createShipment(AWB, A.address, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT, ETA))
        .to.be.revertedWith("Fee-on-transfer token unsupported");
    });

    it("enforces verified forwarders when the toggle is on", async () => {
      await escrow.setRequireVerifiedForwarders(true);
      await expect(create()).to.be.revertedWith("Payer not verified");
      await escrow.connect(B).registerForwarder("Forwarder B", "SG");
      await escrow.verifyForwarder(B.address, true);
      await expect(create()).to.be.revertedWith("Payee not verified");
      await escrow.connect(A).registerForwarder("Forwarder A", "TH");
      await escrow.verifyForwarder(A.address, true);
      await expect(create()).to.emit(escrow, "ShipmentCreated");
    });
  });

  // ── Fee arithmetic at 6 decimals (comment #3) ──────────────────────────────
  describe("fee arithmetic, 6-decimal token", () => {
    // Boundary values: 1 unit (smallest), 199 units (largest fee = 0), 200 units (first fee = 1),
    // 1,000.000001 USDC (non-round), and USD 250,000 (top of the SME range assumed in Section V-C).
    const cases = [1n, 199n, 200n, 1_000_000_001n, 250_000_000_000n];
    for (const amt of cases) {
      it(`amount = ${amt} base units: fee truncates, payee + fee = amount, truncation < 1 unit`, async () => {
        await create("F-" + amt, amt);
        const s = await escrow.getShipment("F-" + amt);
        const exactFeeTimes1e4 = amt * 50n;                      // exact fee, scaled by MAX_BPS
        expect(s.platformFee).to.equal(exactFeeTimes1e4 / 10000n);
        expect(s.amount + s.platformFee).to.equal(amt);
        expect(exactFeeTimes1e4 - s.platformFee * 10000n).to.be.lessThan(10000n);
        await escrow.connect(A).submitAWB("F-" + amt, hashDoc("d"));
        await escrow.connect(o1).attestRCF("F-" + amt);
        await escrow.connect(o2).attestRCF("F-" + amt);
        expect(await escrow.pendingWithdrawals(A.address)).to.equal(s.amount);
        await liabilitiesMatchBalance();
      });
    }
  });

  // ── submitAWB ──────────────────────────────────────────────────────────────
  describe("submitAWB", () => {
    beforeEach(() => create());

    it("A commits the hash; status -> AWB_SUBMITTED", async () => {
      const h = hashDoc("e-AWB document body");
      await expect(escrow.connect(A).submitAWB(AWB, h)).to.emit(escrow, "AWBSubmitted").withArgs(AWB, h, A.address);
      const s = await escrow.getShipment(AWB);
      expect(s.status).to.equal(S.AWB_SUBMITTED);
      expect(s.awbDocHash).to.equal(h);
    });

    it("only A; rejects zero hash; rejects a second submission", async () => {
      await expect(escrow.connect(B).submitAWB(AWB, hashDoc("x"))).to.be.revertedWith("Only Forwarder A can submit AWB");
      await expect(escrow.connect(A).submitAWB(AWB, ethers.ZeroHash)).to.be.revertedWith("Invalid document hash");
      await escrow.connect(A).submitAWB(AWB, hashDoc("x"));
      await expect(escrow.connect(A).submitAWB(AWB, hashDoc("y"))).to.be.revertedWith("Invalid status");
    });

    it("closes once the PENDING deadline has passed, so A cannot revive an expired escrow", async () => {
      await time.increaseTo(ETA + BigInt(PENDING_GRACE));
      await expect(escrow.connect(A).submitAWB(AWB, hashDoc("x"))).to.be.revertedWith("Submission window closed");
    });

    it("unknown shipment reverts", async () => {
      await expect(escrow.connect(A).submitAWB("nope", hashDoc("x"))).to.be.revertedWith("Shipment not found");
    });
  });

  // ── attestRCF: frozen quorum ───────────────────────────────────────────────
  describe("attestRCF (M-of-N, frozen per shipment)", () => {
    beforeEach(async () => {
      await create();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
    });

    it("one attestation does not release; the M-th does", async () => {
      await escrow.connect(o1).attestRCF(AWB);
      expect((await escrow.getShipment(AWB)).status).to.equal(S.AWB_SUBMITTED);
      await expect(escrow.connect(o2).attestRCF(AWB)).to.emit(escrow, "PaymentReleased").withArgs(AWB, A.address, NET);
      expect((await escrow.getShipment(AWB)).status).to.equal(S.COMPLETED);
      expect(await escrow.pendingWithdrawals(A.address)).to.equal(NET);
      expect(await escrow.accruedFees()).to.equal(FEE);
      await liabilitiesMatchBalance();
    });

    it("rejects duplicate, non-oracle, owner, and post-settlement attestations", async () => {
      await escrow.connect(o1).attestRCF(AWB);
      await expect(escrow.connect(o1).attestRCF(AWB)).to.be.revertedWith("Oracle already attested");
      await expect(escrow.connect(other).attestRCF(AWB)).to.be.revertedWith("Not authorized oracle");
      await expect(escrow.connect(owner).attestRCF(AWB)).to.be.revertedWith("Not authorized oracle");
      await escrow.connect(o2).attestRCF(AWB);
      await expect(escrow.connect(o3).attestRCF(AWB)).to.be.revertedWith("Invalid status for RCF");
    });

    it("an oracle added AFTER lock cannot attest the old shipment, but can attest new ones", async () => {
      await govSetOracle(o4.address, true);
      await expect(escrow.connect(o4).attestRCF(AWB)).to.be.revertedWith("Not authorized oracle");
      await create("NEW-1", AMOUNT, BigInt(await time.latest()) + BigInt(DAY));
      await expect(escrow.connect(o4).attestRCF("NEW-1")).to.emit(escrow, "RCFAttested");
    });

    it("an oracle removed AFTER lock still counts for the old shipment, not for new ones", async () => {
      await govSetOracle(o4.address, true);                    // keep N >= M + 1 after the removal
      await govSetOracle(o3.address, false);
      await escrow.connect(o1).attestRCF(AWB);
      await expect(escrow.connect(o3).attestRCF(AWB)).to.emit(escrow, "PaymentReleased");
      await create("NEW-2", AMOUNT, BigInt(await time.latest()) + BigInt(DAY));
      await expect(escrow.connect(o3).attestRCF("NEW-2")).to.be.revertedWith("Not authorized oracle");
    });

    it("raising M after lock does not change the quorum of the old shipment", async () => {
      await govSetOracle(o4.address, true);
      await govSetM(3);
      expect(await escrow.requiredConfirmations()).to.equal(3);
      const [conf, req] = await escrow.getAttestation(AWB);
      expect(conf).to.equal(0);
      expect(req).to.equal(2);
      await escrow.connect(o1).attestRCF(AWB);
      await expect(escrow.connect(o2).attestRCF(AWB)).to.emit(escrow, "PaymentReleased");
    });

    it("RCF may release while PENDING (carriage evidenced by the airline) — documented design choice", async () => {
      await create("P-1", AMOUNT, BigInt(await time.latest()) + BigInt(DAY));
      await escrow.connect(o1).attestRCF("P-1");
      await escrow.connect(o2).attestRCF("P-1");
      const s = await escrow.getShipment("P-1");
      expect(s.status).to.equal(S.COMPLETED);
      expect(s.awbDocHash).to.equal(ethers.ZeroHash);
    });
  });

  // ── Governance timelock ────────────────────────────────────────────────────
  describe("governance timelock", () => {
    it("setOracle / setRequiredConfirmations revert unless queued and GOV_DELAY has elapsed", async () => {
      await expect(escrow.setOracle(o4.address, true)).to.be.revertedWith("Not queued");
      await expect(escrow.queueSetOracle(o4.address, true))
        .to.emit(escrow, "OracleChangeQueued")
        .withArgs(await escrow.setOracleActionId(o4.address, true), o4.address, true, anyValue, anyValue);
      await expect(escrow.setOracle(o4.address, true)).to.be.revertedWith("Timelocked");
      await time.increase(GOV_DELAY);
      await expect(escrow.setOracle(o4.address, true)).to.emit(escrow, "OracleUpdated");
      // a queued action is consumed: it cannot be replayed
      await expect(escrow.setOracle(o4.address, true)).to.be.revertedWith("Not queued");
    });

    it("M = 1 is not admissible, nor M >= N", async () => {
      await expect(escrow.setRequiredConfirmations(1)).to.be.revertedWith("2 <= M <= N - 1");
      await expect(escrow.setRequiredConfirmations(3)).to.be.revertedWith("2 <= M <= N - 1");
    });

    it("cannot remove an oracle if that would make N <= M", async () => {
      await escrow.queueSetOracle(o1.address, false);
      await time.increase(GOV_DELAY);
      await expect(escrow.setOracle(o1.address, false)).to.be.revertedWith("Would make N <= M");
    });

    it("queued changes expire GOV_EXPIRY after maturing and may then be re-queued", async () => {
      await escrow.queueSetOracle(o4.address, true);
      await time.increase(GOV_DELAY + GOV_EXPIRY + 1);
      await expect(escrow.setOracle(o4.address, true)).to.be.revertedWith("Expired");
      await expect(escrow.queueSetOracle(o4.address, true)).to.emit(escrow, "OracleChangeQueued");
      await time.increase(GOV_DELAY);
      await expect(escrow.setOracle(o4.address, true)).to.emit(escrow, "OracleUpdated");
    });

    it("the owner can never be an oracle, and ownership can never pass to an oracle", async () => {
      await escrow.queueSetOracle(owner.address, true);
      await time.increase(GOV_DELAY);
      await expect(escrow.setOracle(owner.address, true)).to.be.revertedWith("Owner cannot be oracle");
      await escrow.transferOwnership(o1.address);                         // two-step: o1 becomes pending
      await expect(escrow.connect(o1).acceptOwnership()).to.be.revertedWith("Oracle cannot own");
      await escrow.transferOwnership(other.address);
      await escrow.connect(other).acceptOwnership();
      expect(await escrow.owner()).to.equal(other.address);
    });

    it("a removed oracle is retired and cannot be re-activated", async () => {
      await govSetOracle(o4.address, true);
      await govSetOracle(o3.address, false);
      await escrow.queueSetOracle(o3.address, true);
      await time.increase(GOV_DELAY);
      await expect(escrow.setOracle(o3.address, true)).to.be.revertedWith("Already active or retired");
    });

    it("queued actions can be cancelled; double-queue rejected; only owner governs", async () => {
      const id = await escrow.setOracleActionId(o4.address, true);
      await escrow.queueSetOracle(o4.address, true);
      await expect(escrow.queueSetOracle(o4.address, true)).to.be.revertedWith("Already queued");
      await expect(escrow.cancelGovAction(id)).to.emit(escrow, "GovCancelled");
      await expect(escrow.cancelGovAction(id)).to.be.revertedWith("Not queued");
      await time.increase(GOV_DELAY);
      await expect(escrow.setOracle(o4.address, true)).to.be.revertedWith("Not queued");
      await expect(escrow.connect(other).queueSetOracle(o4.address, true)).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
      await expect(escrow.connect(other).queueSetRequiredConfirmations(2)).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
      await expect(escrow.connect(other).setOracle(o4.address, true)).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
    });
  });

  // ── confirmByForwarderB ────────────────────────────────────────────────────
  describe("confirmByForwarderB", () => {
    it("B releases after AWB; not before; not by others", async () => {
      await create();
      await expect(escrow.connect(B).confirmByForwarderB(AWB)).to.be.revertedWith("AWB not yet submitted");
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      await expect(escrow.connect(A).confirmByForwarderB(AWB)).to.be.revertedWith("Only Forwarder B can confirm");
      await expect(escrow.connect(B).confirmByForwarderB(AWB)).to.emit(escrow, "PaymentReleased").withArgs(AWB, A.address, NET);
      await liabilitiesMatchBalance();
    });
  });

  // ── Timeout: ETA-anchored, status-dependent, permissionless ────────────────
  describe("claimTimeout", () => {
    it("PENDING: refundable at eta + 72 h, not one second before", async () => {
      await create();
      await time.increaseTo(ETA + BigInt(PENDING_GRACE) - 2n);
      await expect(escrow.connect(B).claimTimeout(AWB)).to.be.revertedWith("Timeout not reached");
      await time.increaseTo(ETA + BigInt(PENDING_GRACE));
      await expect(escrow.connect(B).claimTimeout(AWB)).to.emit(escrow, "Refunded").withArgs(AWB, B.address, AMOUNT, B.address);
      expect(await escrow.pendingWithdrawals(B.address)).to.equal(AMOUNT);
      await liabilitiesMatchBalance();
    });

    it("F3 regression: a booking made 10 days before arrival is NOT refundable 7 days after lock", async () => {
      const eta = BigInt(await time.latest()) + BigInt(10 * DAY);
      await create("EARLY", AMOUNT, eta);
      await escrow.connect(A).submitAWB("EARLY", hashDoc("doc"));
      await time.increase(7 * DAY + 1);
      await expect(escrow.claimTimeout("EARLY")).to.be.revertedWith("Timeout not reached");
    });

    it("AWB_SUBMITTED: not refundable at eta + 72 h; refundable at eta + 7 d", async () => {
      await create();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      expect(await escrow.refundDeadline(AWB)).to.equal(ETA + BigInt(PERFORMED_GRACE));
      await time.increaseTo(ETA + BigInt(PENDING_GRACE));
      await expect(escrow.claimTimeout(AWB)).to.be.revertedWith("Timeout not reached");
      await time.increaseTo(ETA + BigInt(PERFORMED_GRACE));
      await expect(escrow.claimTimeout(AWB)).to.emit(escrow, "Refunded");
    });

    it("permissionless: a third party may trigger it; value still goes to B", async () => {
      await create();
      await time.increaseTo(ETA + BigInt(PENDING_GRACE));
      await expect(escrow.connect(other).claimTimeout(AWB)).to.emit(escrow, "Refunded").withArgs(AWB, B.address, AMOUNT, other.address);
      expect(await escrow.pendingWithdrawals(other.address)).to.equal(0);
      expect(await escrow.pendingWithdrawals(B.address)).to.equal(AMOUNT);
    });

    it("B can extend the ETA for a delayed flight (never shorten); deadline moves with it", async () => {
      await create();
      await expect(escrow.connect(A).extendEta(AWB, ETA + 1n)).to.be.revertedWith("Only Forwarder B can extend");
      await expect(escrow.connect(B).extendEta(AWB, ETA - 1n)).to.be.revertedWith("ETA out of bounds");
      await expect(escrow.connect(B).extendEta(AWB, ETA + BigInt(DAY))).to.emit(escrow, "EtaExtended");
      expect(await escrow.refundDeadline(AWB)).to.equal(ETA + BigInt(DAY) + BigInt(PENDING_GRACE));
    });

    it("settled shipments are not refundable and have an infinite deadline", async () => {
      await create();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      await escrow.connect(o1).attestRCF(AWB);
      await escrow.connect(o2).attestRCF(AWB);
      expect(await escrow.refundDeadline(AWB)).to.equal(2n ** 64n - 1n);
      await time.increaseTo(ETA + BigInt(PERFORMED_GRACE));
      await expect(escrow.claimTimeout(AWB)).to.be.revertedWith("Already settled");
      await expect(escrow.connect(B).extendEta(AWB, ETA + 1n)).to.be.revertedWith("Already settled");
    });
  });

  // ── Withdrawals & fee isolation (F1 regression) ────────────────────────────
  describe("withdraw / withdrawFees", () => {
    it("A withdraws once; double-withdraw rejected", async () => {
      await create();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      await escrow.connect(o1).attestRCF(AWB);
      await escrow.connect(o2).attestRCF(AWB);
      const before = await token.balanceOf(A.address);
      await expect(escrow.connect(A).withdraw()).to.emit(escrow, "Withdrawal").withArgs(A.address, NET);
      expect(await token.balanceOf(A.address)).to.equal(before + NET);
      await expect(escrow.connect(A).withdraw()).to.be.revertedWith("Nothing to withdraw");
      await liabilitiesMatchBalance();
    });

    it("F1 regression: the owner cannot take the fee of an unsettled shipment, and the refund still succeeds", async () => {
      await create();
      await expect(escrow.withdrawFees()).to.be.revertedWith("No fees");
      // a second shipment settles, so some fees ARE withdrawable
      await create("S-2", AMOUNT, ETA);
      await escrow.connect(A).submitAWB("S-2", hashDoc("doc"));
      await escrow.connect(o1).attestRCF("S-2");
      await escrow.connect(o2).attestRCF("S-2");
      await expect(escrow.withdrawFees()).to.emit(escrow, "FeesWithdrawn").withArgs(owner.address, FEE);
      await expect(escrow.connect(other).withdrawFees()).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
      // the first shipment times out and is refunded in full
      await time.increaseTo(ETA + BigInt(PENDING_GRACE));
      await expect(escrow.claimTimeout(AWB)).to.emit(escrow, "Refunded").withArgs(AWB, B.address, AMOUNT, owner.address);
      await escrow.connect(B).withdraw();
      expect(await token.balanceOf(await escrow.getAddress())).to.equal(NET);   // only A's unclaimed net remains
      await liabilitiesMatchBalance();
    });
  });

  describe("guards and access control", () => {
    it("unknown shipment reverts on every per-shipment entry point", async () => {
      await expect(escrow.connect(o1).attestRCF("nope")).to.be.revertedWith("Shipment not found");
      await expect(escrow.connect(B).confirmByForwarderB("nope")).to.be.revertedWith("Shipment not found");
      await expect(escrow.claimTimeout("nope")).to.be.revertedWith("Shipment not found");
      await expect(escrow.connect(B).extendEta("nope", ETA)).to.be.revertedWith("Shipment not found");
    });

    it("rejects a zero payee and an amount above uint128", async () => {
      await expect(escrow.connect(B).createShipment(AWB, ethers.ZeroAddress, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT, ETA))
        .to.be.revertedWith("Invalid forwarder A address");
      await expect(escrow.connect(B).createShipment(AWB, A.address, FLIGHT, ORIGIN, DEST, CARGO, 2n ** 128n, ETA))
        .to.be.revertedWith("Amount too large");
    });

    it("owner-only functions reject other callers", async () => {
      const id = await escrow.setOracleActionId(o4.address, true);
      await escrow.queueSetOracle(o4.address, true);
      const E = "OwnableUnauthorizedAccount";
      await expect(escrow.connect(other).cancelGovAction(id)).to.be.revertedWithCustomError(escrow, E);
      await expect(escrow.connect(other).setRequiredConfirmations(2)).to.be.revertedWithCustomError(escrow, E);
      await expect(escrow.connect(other).verifyForwarder(A.address, true)).to.be.revertedWithCustomError(escrow, E);
      await expect(escrow.connect(other).setRequireVerifiedForwarders(true)).to.be.revertedWithCustomError(escrow, E);
      await expect(escrow.verifyForwarder(other.address, true)).to.be.revertedWith("Not registered");
    });

    it("setOracle rejects the zero address and removal of a non-oracle", async () => {
      await expect(escrow.setOracle(ethers.ZeroAddress, true)).to.be.revertedWith("oracle=0");
      await escrow.queueSetOracle(other.address, false);
      await time.increase(GOV_DELAY);
      await expect(escrow.setOracle(other.address, false)).to.be.revertedWith("Not active");
    });

    it("after the deadline only the refund path is open: no late attestation, no ETA revival", async () => {
      await create();
      await escrow.connect(o1).attestRCF(AWB);
      await time.increaseTo(ETA + BigInt(PENDING_GRACE));
      await expect(escrow.connect(o2).attestRCF(AWB)).to.be.revertedWith("Deadline passed");
      await expect(escrow.connect(B).extendEta(AWB, ETA + BigInt(DAY))).to.be.revertedWith("Deadline passed");
      await expect(escrow.claimTimeout(AWB)).to.emit(escrow, "Refunded");
    });

    it("refundDeadline of an unknown AWB is infinite", async () => {
      expect(await escrow.refundDeadline("nope")).to.equal(2n ** 64n - 1n);
    });

    it("extendEta rejects settled shipments", async () => {
      await create();
      await time.increaseTo(ETA + BigInt(PENDING_GRACE));
      await escrow.claimTimeout(AWB);
      await expect(escrow.connect(B).extendEta(AWB, ETA + 1n)).to.be.revertedWith("Already settled");
    });
  });

  describe("views", () => {
    it("enumerates shipments", async () => {
      await create();
      await create("S-2", AMOUNT, ETA);
      expect(await escrow.getShipmentCount()).to.equal(2);
      expect(await escrow.getAllShipments()).to.deep.equal([AWB, "S-2"]);
      expect(await escrow.isOracleFor(AWB, o1.address)).to.equal(true);
    });
  });
});
