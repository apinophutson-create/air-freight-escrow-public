const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

/**
 * FreightEscrowToken Tests
 *
 * สิ่งที่ทดสอบ (จากเนื้อหาที่เรียน):
 *   ✅ ERC20 approve → transferFrom flow
 *   ✅ SafeERC20 ป้องกันการ transfer ผิดพลาด
 *   ✅ Events emit ถูกต้องทุก step
 *   ✅ Platform fee หักออกจาก amount
 *   ✅ Full happy path: lock → submitAWB → confirmRCF → PaymentReleased
 *   ✅ Timeout + refund flow
 *   ✅ Dispute + resolve flow
 */
describe("FreightEscrowToken (ERC20 version)", function () {
  let usdc, escrow;
  let owner, forwarderA, forwarderB, oracle, other;

  const AWB     = "TG-ERC20-001";
  const FLIGHT  = "TG401";
  const ORIGIN  = "BKK";
  const DEST    = "SIN";
  const CARGO   = "Electronics - 100kg";
  const AMOUNT  = ethers.parseUnits("100", 6); // 100 USDC (6 decimals)

  beforeEach(async () => {
    [owner, forwarderA, forwarderB, oracle, other] = await ethers.getSigners();

    // Deploy MockUSDC
    const USDC = await ethers.getContractFactory("MockUSDC");
    usdc = await USDC.deploy();

    // Deploy FreightEscrowToken ← ส่ง token address เข้า constructor
    const Escrow = await ethers.getContractFactory("FreightEscrowToken");
    escrow = await Escrow.deploy(await usdc.getAddress());

    // Authorize oracle
    await escrow.setOracle(oracle.address, true);

    // Mint tokens to forwarderB สำหรับ testing
    await usdc.mint(forwarderB.address, ethers.parseUnits("10000", 6));
  });

  // ── Helper ────────────────────────────────────────────────────────────────
  async function approveAndCreate(awb = AWB, amount = AMOUNT) {
    // 1. Forwarder B approve escrow contract ก่อน (ERC20 pattern)
    await usdc.connect(forwarderB).approve(await escrow.getAddress(), amount);
    // 2. จากนั้น createShipment — contract จะ transferFrom เองอัตโนมัติ
    return escrow.connect(forwarderB).createShipment(
      awb, forwarderA.address, FLIGHT, ORIGIN, DEST, CARGO, amount
    );
  }

  function hashAWBDoc(content) {
    return ethers.keccak256(ethers.toUtf8Bytes(content));
  }

  // ── ERC20 Approve/TransferFrom Pattern ───────────────────────────────────
  describe("ERC20 approve → createShipment pattern", () => {
    it("rejects if no approval given", async () => {
      // ไม่ approve → revert ด้วย ERC20 insufficient allowance
      await expect(
        escrow.connect(forwarderB).createShipment(
          AWB, forwarderA.address, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT
        )
      ).to.be.reverted;
    });

    it("rejects if approval is too small", async () => {
      const tooSmall = AMOUNT - 1n;
      await usdc.connect(forwarderB).approve(await escrow.getAddress(), tooSmall);
      await expect(
        escrow.connect(forwarderB).createShipment(
          AWB, forwarderA.address, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT
        )
      ).to.be.reverted;
    });

    it("locks tokens and emits ShipmentCreated after approve", async () => {
      const escrowAddr = await escrow.getAddress();

      await usdc.connect(forwarderB).approve(escrowAddr, AMOUNT);

      const balBefore = await usdc.balanceOf(forwarderB.address);

      await expect(
        escrow.connect(forwarderB).createShipment(
          AWB, forwarderA.address, FLIGHT, ORIGIN, DEST, CARGO, AMOUNT
        )
      )
        .to.emit(escrow, "ShipmentCreated")
        .withArgs(
          AWB, forwarderA.address, forwarderB.address,
          anyValue, await usdc.getAddress(),
          FLIGHT, ORIGIN, DEST
        );

      // ยืนยัน tokens ถูกดึงจาก forwarderB เข้า escrow contract
      const balAfter = await usdc.balanceOf(forwarderB.address);
      expect(balBefore - balAfter).to.equal(AMOUNT);

      const vaultBal = await usdc.balanceOf(escrowAddr);
      expect(vaultBal).to.equal(AMOUNT);
    });

    it("deducts 0.5% platform fee from locked amount", async () => {
      await approveAndCreate();
      const s = await escrow.getShipment(AWB);

      const expectedFee = (AMOUNT * 50n) / 10000n;
      expect(s.platformFee).to.equal(expectedFee);
      expect(s.amount).to.equal(AMOUNT - expectedFee);
    });
  });

  // ── Full Happy Path ───────────────────────────────────────────────────────
  describe("Full flow: lock → AWB → Oracle → Release", () => {
    it("releases tokens to Forwarder A when oracle confirms RCF", async () => {
      // Step 1: Lock
      await approveAndCreate();

      // Step 2: Forwarder A ส่ง AWB hash
      const docHash = hashAWBDoc("AWB Document Content");
      await expect(escrow.connect(forwarderA).submitAWB(AWB, docHash))
        .to.emit(escrow, "AWBSubmitted")
        .withArgs(AWB, docHash, forwarderA.address);

      // Step 3: Oracle ยืนยัน RCF → ปล่อยเงินอัตโนมัติ
      const balBefore = await usdc.balanceOf(forwarderA.address);

      await expect(escrow.connect(oracle).confirmRCF(AWB))
        .to.emit(escrow, "RCFConfirmed")
        .and.to.emit(escrow, "PaymentReleased")
        .withArgs(AWB, forwarderA.address, anyValue);

      const balAfter = await usdc.balanceOf(forwarderA.address);
      const s = await escrow.getShipment(AWB);

      expect(s.status).to.equal(3); // COMPLETED
      expect(balAfter - balBefore).to.equal(s.amount);
    });

    it("Forwarder B can manually confirm and release", async () => {
      await approveAndCreate();
      await escrow.connect(forwarderA).submitAWB(AWB, hashAWBDoc("doc"));

      await expect(escrow.connect(forwarderB).confirmByForwarderB(AWB))
        .to.emit(escrow, "PaymentReleased");

      const s = await escrow.getShipment(AWB);
      expect(s.status).to.equal(3); // COMPLETED
    });
  });

  // ── Timeout Refund ────────────────────────────────────────────────────────
  describe("Timeout refund", () => {
    it("Forwarder B reclaims full amount after 7 days with no AWB", async () => {
      await approveAndCreate();

      await time.increase(7 * 24 * 60 * 60 + 1);

      const balBefore = await usdc.balanceOf(forwarderB.address);
      await expect(escrow.connect(forwarderB).claimTimeout(AWB))
        .to.emit(escrow, "Refunded")
        .withArgs(AWB, forwarderB.address, anyValue);

      const balAfter = await usdc.balanceOf(forwarderB.address);
      // ได้คืนทั้งหมด (รวม fee เพราะ AWB ไม่ถูกส่ง)
      expect(balAfter - balBefore).to.equal(AMOUNT);
    });

    it("reverts if timeout not reached", async () => {
      await approveAndCreate();
      await expect(
        escrow.connect(forwarderB).claimTimeout(AWB)
      ).to.be.revertedWith("Timeout period not reached");
    });
  });

  // ── Dispute Flow ──────────────────────────────────────────────────────────
  describe("Dispute + resolution", () => {
    beforeEach(async () => {
      await approveAndCreate();
      await escrow.connect(forwarderA).submitAWB(AWB, hashAWBDoc("doc"));
    });

    it("emits DisputeRaised and sets DISPUTED status", async () => {
      await expect(escrow.connect(forwarderA).raiseDispute(AWB))
        .to.emit(escrow, "DisputeRaised")
        .withArgs(AWB, forwarderA.address);

      expect((await escrow.getShipment(AWB)).status).to.equal(5); // DISPUTED
    });

    it("owner resolves in Forwarder A's favour", async () => {
      await escrow.connect(forwarderA).raiseDispute(AWB);
      const balBefore = await usdc.balanceOf(forwarderA.address);

      await expect(escrow.connect(owner).resolveDispute(AWB, forwarderA.address))
        .to.emit(escrow, "DisputeResolved");

      const balAfter = await usdc.balanceOf(forwarderA.address);
      expect(balAfter).to.be.gt(balBefore);
    });

    it("owner resolves in Forwarder B's favour (refund)", async () => {
      await escrow.connect(forwarderB).raiseDispute(AWB);
      const balBefore = await usdc.balanceOf(forwarderB.address);

      await escrow.connect(owner).resolveDispute(AWB, forwarderB.address);

      const s = await escrow.getShipment(AWB);
      expect(s.status).to.equal(4); // REFUNDED
      const balAfter = await usdc.balanceOf(forwarderB.address);
      expect(balAfter).to.be.gt(balBefore);
    });
  });

  // ── Platform Fee Withdrawal ───────────────────────────────────────────────
  describe("Fee withdrawal", () => {
    it("owner withdraws accumulated fees in tokens", async () => {
      await approveAndCreate("FW-001");
      await approveAndCreate("FW-002");

      const ownerBalBefore = await usdc.balanceOf(owner.address);
      const fees = await escrow.totalFeesCollected();
      expect(fees).to.be.gt(0);

      await escrow.connect(owner).withdrawFees();

      const ownerBalAfter = await usdc.balanceOf(owner.address);
      expect(ownerBalAfter - ownerBalBefore).to.equal(fees);
      expect(await escrow.totalFeesCollected()).to.equal(0);
    });
  });

  // ── ERC4626 EscrowVault (Standalone Demo) ─────────────────────────────────
  describe("EscrowVault (ERC4626)", () => {
    let vault;

    beforeEach(async () => {
      const Vault = await ethers.getContractFactory("EscrowVault");
      vault = await Vault.deploy(await usdc.getAddress());

      // mint tokens to owner for yield simulation
      await usdc.mint(owner.address, ethers.parseUnits("1000", 6));
    });

    it("deploys with correct underlying asset", async () => {
      expect(await vault.asset()).to.equal(await usdc.getAddress());
    });

    it("deposit → receives shares, redeem → gets assets back", async () => {
      const depositAmount = ethers.parseUnits("100", 6);

      // Approve vault
      await usdc.connect(forwarderB).approve(await vault.getAddress(), depositAmount);

      // Deposit → mint shares
      await vault.connect(forwarderB).deposit(depositAmount, forwarderB.address);

      const shares = await vault.balanceOf(forwarderB.address);
      expect(shares).to.be.gt(0);
      expect(await vault.totalAssets()).to.equal(depositAmount);

      // Redeem shares → get assets back
      await vault.connect(forwarderB).redeem(shares, forwarderB.address, forwarderB.address);
      expect(await vault.balanceOf(forwarderB.address)).to.equal(0);
    });

    it("simulated yield increases assets per share", async () => {
      const depositAmount = ethers.parseUnits("100", 6);
      const yieldAmount   = ethers.parseUnits("10", 6); // 10% yield

      // Deposit
      await usdc.connect(forwarderB).approve(await vault.getAddress(), depositAmount);
      await vault.connect(forwarderB).deposit(depositAmount, forwarderB.address);

      const sharesBefore   = await vault.balanceOf(forwarderB.address);
      const assetsBefore   = await vault.convertToAssets(sharesBefore);

      // Simulate yield (10 USDC injected into vault)
      await usdc.connect(owner).approve(await vault.getAddress(), yieldAmount);
      await vault.connect(owner).simulateYield(yieldAmount);

      const assetsAfter = await vault.convertToAssets(sharesBefore);

      // ผู้ฝากได้ yield → assets ต่อ share เพิ่มขึ้น
      expect(assetsAfter).to.be.gt(assetsBefore);
      expect(assetsAfter - assetsBefore).to.be.closeTo(yieldAmount, 1n);
    });

    it("pricePerShare increases with yield", async () => {
      const depositAmount = ethers.parseUnits("100", 6);
      const yieldAmount   = ethers.parseUnits("5", 6);

      await usdc.connect(forwarderB).approve(await vault.getAddress(), depositAmount);
      await vault.connect(forwarderB).deposit(depositAmount, forwarderB.address);

      const priceBefore = await vault.pricePerShare();

      await usdc.connect(owner).approve(await vault.getAddress(), yieldAmount);
      await vault.connect(owner).simulateYield(yieldAmount);

      const priceAfter = await vault.pricePerShare();
      expect(priceAfter).to.be.gt(priceBefore);
    });
  });
});

function anyValue() { return true; }
