const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("FreightEscrow", function () {
  let contract;
  let owner, forwarderA, forwarderB, oracle, other;

  const AWB = "TG-12345678";
  const FLIGHT = "TG401";
  const ORIGIN = "BKK";
  const DEST = "SIN";
  const CARGO = "Electronics - 100kg";
  const DEPOSIT = ethers.parseEther("0.1");

  beforeEach(async () => {
    [owner, forwarderA, forwarderB, oracle, other] = await ethers.getSigners();

    const Factory = await ethers.getContractFactory("FreightEscrow");
    contract = await Factory.deploy();

    // Authorize separate oracle address
    await contract.setOracle(oracle.address, true);
  });

  // ── Helper ─────────────────────────────────────────────────────────────────
  async function createShipment(awb = AWB) {
    return contract.connect(forwarderB).createShipment(
      awb, forwarderA.address, FLIGHT, ORIGIN, DEST, CARGO,
      { value: DEPOSIT }
    );
  }

  function hashAWBDoc(content) {
    return ethers.keccak256(ethers.toUtf8Bytes(content));
  }

  // ── Tests ──────────────────────────────────────────────────────────────────

  describe("createShipment", () => {
    it("locks funds and emits ShipmentCreated", async () => {
      await expect(createShipment())
        .to.emit(contract, "ShipmentCreated")
        .withArgs(AWB, forwarderA.address, forwarderB.address, anyValue, FLIGHT, ORIGIN, DEST);

      const s = await contract.getShipment(AWB);
      expect(s.status).to.equal(0); // PENDING
      expect(s.forwarderA).to.equal(forwarderA.address);
      expect(s.forwarderB).to.equal(forwarderB.address);
    });

    it("deducts platform fee from deposit", async () => {
      await createShipment();
      const s = await contract.getShipment(AWB);
      const expectedFee = (DEPOSIT * 50n) / 10000n;
      expect(s.platformFee).to.equal(expectedFee);
      expect(s.amount).to.equal(DEPOSIT - expectedFee);
    });

    it("reverts on duplicate AWB", async () => {
      await createShipment();
      await expect(createShipment()).to.be.revertedWith("AWB already exists");
    });

    it("reverts with zero deposit", async () => {
      await expect(
        contract.connect(forwarderB).createShipment(
          AWB, forwarderA.address, FLIGHT, ORIGIN, DEST, CARGO, { value: 0 }
        )
      ).to.be.revertedWith("Must deposit funds");
    });
  });

  describe("submitAWB", () => {
    beforeEach(createShipment);

    it("forwarder A submits AWB hash and status changes", async () => {
      const docHash = hashAWBDoc("AWB Document Content");
      await expect(contract.connect(forwarderA).submitAWB(AWB, docHash))
        .to.emit(contract, "AWBSubmitted")
        .withArgs(AWB, docHash, forwarderA.address);

      const s = await contract.getShipment(AWB);
      expect(s.status).to.equal(1); // AWB_SUBMITTED
      expect(s.awbDocHash).to.equal(docHash);
    });

    it("reverts if not forwarder A", async () => {
      const docHash = hashAWBDoc("test");
      await expect(
        contract.connect(forwarderB).submitAWB(AWB, docHash)
      ).to.be.revertedWith("Only Forwarder A can submit AWB");
    });
  });

  describe("confirmRCF (Oracle)", () => {
    beforeEach(async () => {
      await createShipment();
      await contract.connect(forwarderA).submitAWB(AWB, hashAWBDoc("doc"));
    });

    it("releases payment to forwarder A", async () => {
      const balanceBefore = await ethers.provider.getBalance(forwarderA.address);
      await expect(contract.connect(oracle).confirmRCF(AWB))
        .to.emit(contract, "PaymentReleased");

      const balanceAfter = await ethers.provider.getBalance(forwarderA.address);
      const s = await contract.getShipment(AWB);
      expect(s.status).to.equal(3); // COMPLETED
      expect(balanceAfter - balanceBefore).to.equal(s.amount);
    });

    it("reverts if called by non-oracle", async () => {
      await expect(
        contract.connect(other).confirmRCF(AWB)
      ).to.be.revertedWith("Not authorized oracle");
    });
  });

  describe("confirmByForwarderB", () => {
    beforeEach(async () => {
      await createShipment();
      await contract.connect(forwarderA).submitAWB(AWB, hashAWBDoc("doc"));
    });

    it("forwarder B can manually confirm and release payment", async () => {
      await expect(contract.connect(forwarderB).confirmByForwarderB(AWB))
        .to.emit(contract, "PaymentReleased");

      const s = await contract.getShipment(AWB);
      expect(s.status).to.equal(3); // COMPLETED
    });
  });

  describe("claimTimeout", () => {
    beforeEach(createShipment);

    it("forwarder B reclaims funds after 7 days with no AWB", async () => {
      await time.increase(7 * 24 * 60 * 60 + 1);
      const balanceBefore = await ethers.provider.getBalance(forwarderB.address);
      const tx = await contract.connect(forwarderB).claimTimeout(AWB);
      const receipt = await tx.wait();
      const gasCost = receipt.gasUsed * tx.gasPrice;
      const balanceAfter = await ethers.provider.getBalance(forwarderB.address);

      expect(balanceAfter + gasCost - balanceBefore).to.equal(DEPOSIT);
    });

    it("reverts before timeout", async () => {
      await expect(
        contract.connect(forwarderB).claimTimeout(AWB)
      ).to.be.revertedWith("Timeout period not reached");
    });
  });

  describe("dispute flow", () => {
    beforeEach(async () => {
      await createShipment();
      await contract.connect(forwarderA).submitAWB(AWB, hashAWBDoc("doc"));
    });

    it("forwarder A raises dispute and owner resolves in A's favour", async () => {
      await expect(contract.connect(forwarderA).raiseDispute(AWB))
        .to.emit(contract, "DisputeRaised");

      const s = await contract.getShipment(AWB);
      expect(s.status).to.equal(5); // DISPUTED

      await expect(contract.connect(owner).resolveDispute(AWB, forwarderA.address))
        .to.emit(contract, "DisputeResolved");
    });

    it("owner resolves in B's favour (refund)", async () => {
      await contract.connect(forwarderB).raiseDispute(AWB);
      const balanceBefore = await ethers.provider.getBalance(forwarderB.address);
      await contract.connect(owner).resolveDispute(AWB, forwarderB.address);
      const s = await contract.getShipment(AWB);
      expect(s.status).to.equal(4); // REFUNDED
    });
  });

  describe("getShipmentCount", () => {
    it("tracks total shipments", async () => {
      expect(await contract.getShipmentCount()).to.equal(0);
      await createShipment("TG-001");
      await createShipment("TG-002");
      expect(await contract.getShipmentCount()).to.equal(2);
    });
  });
});

function anyValue() { return true; }
