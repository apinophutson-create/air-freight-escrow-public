/**
 * Deploy FreightEscrowV3 + MockUSDC (6 decimals).
 *
 *   ORACLES=0xAAA,0xBBB,0xCCC REQUIRED_CONFIRMATIONS=2 npx hardhat run scripts/deployV3.js --network sepolia
 *
 * ORACLES must list at least M + 1 independently operated attestor addresses, none of them the
 * deployer (the contract rejects the owner as an oracle). Later changes go through the timelock:
 *   queueSetOracle(addr, true) -> wait GOV_DELAY (2 d) -> setOracle(addr, true) within GOV_EXPIRY (7 d)
 */
const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  const oracles = (process.env.ORACLES || "").split(",").map((s) => s.trim()).filter((s) => ethers.isAddress(s));
  const m = Number(process.env.REQUIRED_CONFIRMATIONS || 2);
  if (oracles.length < m + 1) throw new Error(`ORACLES must contain at least M + 1 = ${m + 1} addresses`);
  if (oracles.some((o) => o.toLowerCase() === deployer.address.toLowerCase())) {
    throw new Error("the deployer (owner) cannot be an oracle");
  }

  const token = await (await ethers.getContractFactory("MockUSDC")).deploy();
  await token.waitForDeployment();
  const escrow = await (await ethers.getContractFactory("FreightEscrowV3")).deploy(await token.getAddress(), oracles, m);
  await escrow.waitForDeployment();

  console.log("MockUSDC (mUSDC, 6 dp) :", await token.getAddress());
  console.log("FreightEscrowV3        :", await escrow.getAddress());
  console.log(`Oracle set             : ${oracles.join(", ")}  (M = ${m} of N = ${oracles.length})`);
  console.log("\nVerify:");
  console.log(`npx hardhat verify --network sepolia ${await token.getAddress()}`);
  console.log(`npx hardhat verify --network sepolia ${await escrow.getAddress()} ${await token.getAddress()} '[${oracles.map((o) => `"${o}"`).join(",")}]' ${m}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
