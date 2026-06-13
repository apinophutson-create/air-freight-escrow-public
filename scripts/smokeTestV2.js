/**
 * Live end-to-end smoke test against the DEPLOYED FreightEscrowV2 on Sepolia.
 *
 *   npx hardhat run scripts/smokeTestV2.js --network sepolia
 *
 * Flow: B(owner) escrows CGX -> A(ephemeral) submits AWB -> oracle attests RCF
 *       -> auto-release -> A withdraws. Prints Etherscan links.
 *
 * Requires .env: PRIVATE_KEY (owner = oracle, holds CGX + Sepolia ETH).
 */
const { ethers } = require("hardhat");

const ESCROW = "0x030c8953461Af77ABc2Cb8D8B1a246B5835fEA6C";
const TOKEN  = "0x05d1E1322f3Fa137bCa9cdc73604b6CD4bc3d44c";
const tx = (h) => `https://sepolia.etherscan.io/tx/${h}`;

async function main() {
  const [B] = await ethers.getSigners();                 // owner = Forwarder B + oracle
  const provider = ethers.provider;
  const A = ethers.Wallet.createRandom().connect(provider); // ephemeral Forwarder A

  const escrowB = await ethers.getContractAt("FreightEscrowV2", ESCROW, B);
  const escrowA = await ethers.getContractAt("FreightEscrowV2", ESCROW, A);
  const tokenB  = await ethers.getContractAt("CargoX", TOKEN, B);
  const tokenA  = await ethers.getContractAt("CargoX", TOKEN, A);

  const AWB = "SMOKE-" + Math.floor(Date.now() / 1000);
  const amount = ethers.parseUnits("100", 18);
  console.log("B (owner/oracle):", B.address);
  console.log("A (ephemeral)   :", A.address);
  console.log("AWB             :", AWB, "\n");

  // 0) fund A with a little ETH for gas
  let t = await B.sendTransaction({ to: A.address, value: ethers.parseEther("0.003") });
  await t.wait(); console.log("0) funded A with gas       ", tx(t.hash));

  // 1) B approve + createShipment
  t = await tokenB.approve(ESCROW, amount); await t.wait();
  console.log("1a) approve                ", tx(t.hash));
  t = await escrowB.createShipment(AWB, A.address, "TG401", "BKK", "SIN", "Smoke test cargo", amount);
  await t.wait(); console.log("1b) createShipment         ", tx(t.hash));

  // 2) A submitAWB
  const docHash = ethers.keccak256(ethers.toUtf8Bytes("AWB document " + AWB));
  t = await escrowA.submitAWB(AWB, docHash); await t.wait();
  console.log("2) submitAWB (A)           ", tx(t.hash));

  // 3) oracle (B) attestRCF -> auto release at M=1
  t = await escrowB.attestRCF(AWB); await t.wait();
  console.log("3) attestRCF (oracle)      ", tx(t.hash));

  const s = await escrowB.getShipment(AWB);
  console.log("   status =", Number(s.status), "(3=COMPLETED)  net =", ethers.formatUnits(s.amount, 18), "CGX");
  const pending = await escrowB.pendingWithdrawals(A.address);
  console.log("   A pending withdrawal =", ethers.formatUnits(pending, 18), "CGX");

  // 4) A withdraw
  t = await escrowA.withdraw(); await t.wait();
  console.log("4) withdraw (A)            ", tx(t.hash));
  const balA = await tokenA.balanceOf(A.address);
  console.log("   A CGX balance =", ethers.formatUnits(balA, 18), "CGX");

  const ok = Number(s.status) === 3 && balA === s.amount;
  console.log("\n" + (ok ? "✅ SMOKE TEST PASSED — full lifecycle works on-chain" : "❌ MISMATCH — inspect above"));
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
