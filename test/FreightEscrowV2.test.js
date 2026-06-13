const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

describe("FreightEscrowV2", function () {
  let token, escrow;
  let owner, A, B, oracle1, oracle2, arbiter, other;

  const AWB    = "TG-12345678";
  const FLIGHT = "TG401";
  const ORIGIN = "BKK";
  const DEST   = "SIN";
  const CARGO  = "Electronics - 100kg";
  const AMOUNT = ethers.parseUnits("1000", 18);   // 1,000 CGX
  const FEE    = (AMOUNT * 50n) / 10000n;          // 0.5%
  const NET    = AMOUNT - FEE;

  // status enum
  const S = { PENDING: 0, AWB_SUBMITTED: 1, RCF_CONFIRMED: 2, COMPLETED: 3, REFUNDED: 4, DISPUTED: 5 };

  beforeEach(async () => {
    [owner, A, B, oracle1, oracle2, arbiter, other] = await ethers.getSigners();

    const Token = await ethers.getContractFactory("CargoX");
    token = await Token.deploy();

    const Escrow = await ethers.getContractFactory("FreightEscrowV2");
    escrow = await Escrow.deploy(await token.getAddress(), arbiter.address);

    // Fund B and approve escrow
    await token.mint(B.address, ethers.parseUnits("100000", 18));
    await token.connect(B).approve(await escrow.getAddress(), ethers.MaxUint256);
  });

  function hashDoc(content) {
    return ethers.keccak256(ethers.toUtf8Bytes(content));
  }

  async function createShipment(awb = AWB, amount = AMOUNT) {
    return escrow.connect(B).createShipment(awb, A.address, FLIGHT, ORIGIN, DEST, CARGO, amount);
  }

  // ── Deployment ─────────────────────────────────────────────────────────────
  describe("deployment", () => {
    it("sets token, owner-oracle, threshold, and arbiter", async () => {
      expect(await escrow.paymentToken()).to.equal(await token.getAddress());
      expect(await escrow.oracles(owner.address)).to.equal(true);
      expect(await escrow.oracleCount()).to.equal(1);
      expect(await escrow.requiredConfirmations()).to.equal(1);
      expect(await escrow.arbiter()).to.equal(arbiter.address);
    });

    it("reverts on zero token", async () => {
      const Escrow = await ethers.getContractFactory("FreightEscrowV2");
      await expect(Escrow.deploy(ethers.ZeroAddress, arbiter.address)).to.be.revertedWith("token=0");
    });

    it("arbiter defaults to owner when zero", async () => {
      const Escrow = await ethers.getContractFactory("FreightEscrowV2");
      const e = await Escrow.deploy(await token.getAddress(), ethers.ZeroAddress);
      expect(await e.arbiter()).to.equal(owner.address);
    });
  });

  // ── createShipment ─────────────────────────────────────────────────────────
  describe("createShipment", () => {
    it("pulls tokens, stores net amount/fee, emits event", async () => {
      await expect(createShipment())
        .to.emit(escrow, "ShipmentCreated")
        .withArgs(AWB, A.address, B.address, NET, FLIGHT, ORIGIN, DEST);

      expect(await token.balanceOf(await escrow.getAddress())).to.equal(AMOUNT);

      const s = await escrow.getShipment(AWB);
      expect(s.status).to.equal(S.PENDING);
      expect(s.amount).to.equal(NET);
      expect(s.platformFee).to.equal(FEE);
      expect(await escrow.totalFeesCollected()).to.equal(FEE);
    });

    it("reverts on zero amount, self-counterparty, duplicate AWB", async () => {
      await expect(escrow.connect(B).createShipment(AWB, A.address, FLIGHT, ORIGIN, DEST, CARGO, 0))
        .to.be.revertedWith("Must deposit funds");
      await expect(escrow.connect(B).createShipment(AWB, B.address, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT))
        .to.be.revertedWith("Cannot be own counterparty");
      await createShipment();
      await expect(createShipment()).to.be.revertedWith("AWB already exists");
    });

    it("reverts without token approval", async () => {
      await token.connect(other).approve(await escrow.getAddress(), 0);
      await token.mint(other.address, AMOUNT);
      await expect(
        escrow.connect(other).createShipment("X-1", A.address, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT)
      ).to.be.reverted; // SafeERC20: insufficient allowance
    });

    it("enforces verified forwarders when toggle on", async () => {
      await escrow.setRequireVerifiedForwarders(true);
      await expect(createShipment()).to.be.revertedWith("Payer not verified");

      await escrow.connect(B).registerForwarder("Forwarder B", "SG");
      await escrow.connect(A).registerForwarder("Forwarder A", "TH");
      await escrow.verifyForwarder(B.address, true);
      await escrow.verifyForwarder(A.address, true);
      await expect(createShipment()).to.emit(escrow, "ShipmentCreated");
    });
  });

  // ── submitAWB ──────────────────────────────────────────────────────────────
  describe("submitAWB", () => {
    beforeEach(createShipment);

    it("A submits hash, status -> AWB_SUBMITTED", async () => {
      const h = hashDoc("e-AWB document body");
      await expect(escrow.connect(A).submitAWB(AWB, h))
        .to.emit(escrow, "AWBSubmitted").withArgs(AWB, h, A.address);
      const s = await escrow.getShipment(AWB);
      expect(s.status).to.equal(S.AWB_SUBMITTED);
      expect(s.awbDocHash).to.equal(h);
    });

    it("only A; rejects zero hash", async () => {
      await expect(escrow.connect(B).submitAWB(AWB, hashDoc("x")))
        .to.be.revertedWith("Only Forwarder A can submit AWB");
      await expect(escrow.connect(A).submitAWB(AWB, ethers.ZeroHash))
        .to.be.revertedWith("Invalid document hash");
    });
  });

  // ── Decentralized oracle (M-of-N) ──────────────────────────────────────────
  describe("attestRCF (M-of-N)", () => {
    beforeEach(async () => {
      await createShipment();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
    });

    it("single oracle (M=1) releases immediately to A's pending balance", async () => {
      await expect(escrow.connect(owner).attestRCF(AWB))
        .to.emit(escrow, "RCFConfirmed").withArgs(AWB)
        .and.to.emit(escrow, "PaymentReleased").withArgs(AWB, A.address, NET);
      expect(await escrow.getShipment(AWB).then((s) => s.status)).to.equal(S.COMPLETED);
      expect(await escrow.pendingWithdrawals(A.address)).to.equal(NET);
    });

    it("requires M attestations from distinct oracles before release (M=2 of 2)", async () => {
      await escrow.setOracle(oracle1.address, true); // N=2
      await escrow.setRequiredConfirmations(2);      // M=2

      // first attestation: no release yet
      await expect(escrow.connect(owner).attestRCF(AWB))
        .to.emit(escrow, "RCFAttested").withArgs(AWB, owner.address, 1, 2);
      expect((await escrow.getShipment(AWB)).status).to.equal(S.AWB_SUBMITTED);
      expect(await escrow.pendingWithdrawals(A.address)).to.equal(0);

      // second distinct oracle: release
      await expect(escrow.connect(oracle1).attestRCF(AWB))
        .to.emit(escrow, "PaymentReleased").withArgs(AWB, A.address, NET);
      expect((await escrow.getShipment(AWB)).status).to.equal(S.COMPLETED);
    });

    it("same oracle cannot attest twice", async () => {
      await escrow.setOracle(oracle1.address, true);
      await escrow.setRequiredConfirmations(2);
      await escrow.connect(owner).attestRCF(AWB);
      await expect(escrow.connect(owner).attestRCF(AWB)).to.be.revertedWith("Oracle already attested");
    });

    it("non-oracle cannot attest", async () => {
      await expect(escrow.connect(other).attestRCF(AWB)).to.be.revertedWith("Not authorized oracle");
    });
  });

  // ── confirmByForwarderB ────────────────────────────────────────────────────
  describe("confirmByForwarderB", () => {
    it("B can release after AWB submitted", async () => {
      await createShipment();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      await expect(escrow.connect(B).confirmByForwarderB(AWB))
        .to.emit(escrow, "PaymentReleased").withArgs(AWB, A.address, NET);
      expect(await escrow.pendingWithdrawals(A.address)).to.equal(NET);
    });
  });

  // ── Withdrawals (pull-over-push) ───────────────────────────────────────────
  describe("withdraw", () => {
    it("A withdraws credited funds; balance moves; cannot double-withdraw", async () => {
      await createShipment();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      await escrow.connect(owner).attestRCF(AWB);

      const before = await token.balanceOf(A.address);
      await expect(escrow.connect(A).withdraw())
        .to.emit(escrow, "Withdrawal").withArgs(A.address, NET);
      expect(await token.balanceOf(A.address)).to.equal(before + NET);
      expect(await escrow.pendingWithdrawals(A.address)).to.equal(0);
      await expect(escrow.connect(A).withdraw()).to.be.revertedWith("Nothing to withdraw");
    });

    it("owner withdraws platform fees", async () => {
      await createShipment();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      await escrow.connect(owner).attestRCF(AWB);
      const before = await token.balanceOf(owner.address);
      await escrow.connect(owner).withdrawFees();
      expect(await token.balanceOf(owner.address)).to.equal(before + FEE);
      expect(await escrow.totalFeesCollected()).to.equal(0);
    });
  });

  // ── Timeout refund ─────────────────────────────────────────────────────────
  describe("claimTimeout", () => {
    it("B reclaims full amount (incl. fee) after 7 days if no AWB", async () => {
      await createShipment();
      await time.increase(7 * 24 * 60 * 60 + 1);
      await expect(escrow.connect(B).claimTimeout(AWB))
        .to.emit(escrow, "Refunded").withArgs(AWB, B.address, AMOUNT);
      expect(await escrow.pendingWithdrawals(B.address)).to.equal(AMOUNT);
      expect(await escrow.totalFeesCollected()).to.equal(0);
    });

    it("reverts before timeout / after AWB submitted", async () => {
      await createShipment();
      await expect(escrow.connect(B).claimTimeout(AWB)).to.be.revertedWith("Timeout not reached");
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      await time.increase(7 * 24 * 60 * 60 + 1);
      await expect(escrow.connect(B).claimTimeout(AWB)).to.be.revertedWith("AWB already submitted");
    });
  });

  // ── Disputes (arbiter-resolved) ────────────────────────────────────────────
  describe("disputes", () => {
    beforeEach(async () => {
      await createShipment();
      await escrow.connect(A).submitAWB(AWB, hashDoc("doc"));
      await escrow.connect(B).raiseDispute(AWB);
    });

    it("party raises dispute -> DISPUTED", async () => {
      expect((await escrow.getShipment(AWB)).status).to.equal(S.DISPUTED);
    });

    it("only arbiter resolves; awards A net, or B full", async () => {
      await expect(escrow.connect(owner).resolveDispute(AWB, A.address)).to.be.revertedWith("Not arbiter");

      await expect(escrow.connect(arbiter).resolveDispute(AWB, A.address))
        .to.emit(escrow, "DisputeResolved").withArgs(AWB, A.address, NET);
      expect(await escrow.pendingWithdrawals(A.address)).to.equal(NET);
    });

    it("awards B the full amount incl. fee", async () => {
      await escrow.connect(arbiter).resolveDispute(AWB, B.address);
      expect(await escrow.pendingWithdrawals(B.address)).to.equal(AMOUNT);
      expect(await escrow.totalFeesCollected()).to.equal(0);
    });
  });

  // ── Admin: oracle set & threshold ──────────────────────────────────────────
  describe("oracle administration", () => {
    it("tracks oracleCount and clamps threshold on removal", async () => {
      await escrow.setOracle(oracle1.address, true);
      await escrow.setOracle(oracle2.address, true);
      expect(await escrow.oracleCount()).to.equal(3);
      await escrow.setRequiredConfirmations(3);

      await escrow.setOracle(oracle2.address, false); // N=2, M should clamp to 2
      expect(await escrow.oracleCount()).to.equal(2);
      expect(await escrow.requiredConfirmations()).to.equal(2);
    });

    it("cannot remove the last oracle; M within [1,N]", async () => {
      await expect(escrow.setOracle(owner.address, false)).to.be.revertedWith("Need >=1 oracle");
      await expect(escrow.setRequiredConfirmations(2)).to.be.revertedWith("1 <= M <= N");
    });

    it("only owner administers", async () => {
      await expect(escrow.connect(other).setOracle(oracle1.address, true)).to.be.reverted;
      await expect(escrow.connect(other).setArbiter(other.address)).to.be.reverted;
    });
  });
});
