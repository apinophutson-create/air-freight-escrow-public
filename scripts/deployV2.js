/**
 * Deploy FreightEscrowV2 + CargoX (CGX) stablecoin-like ERC-20 to a network.
 *
 *   npx hardhat run scripts/deployV2.js --network sepolia
 *   npx hardhat run scripts/deployV2.js --network localhost
 *
 * Prints addresses to copy into:
 *   - frontend env: NEXT_PUBLIC_CONTRACT_ADDRESS, NEXT_PUBLIC_TOKEN_ADDRESS
 *   - server env  : CONTRACT_ADDRESS (oracle route)
 *
 * Optionally authorize extra oracles via EXTRA_ORACLES (comma-separated) in .env.
 */
const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  const bal = await ethers.provider.getBalance(deployer.address);
  console.log("Deployer:", deployer.address);
  console.log("Balance :", ethers.formatEther(bal), "ETH\n");

  // 1. Token (CargoX / CGX) — used as the settlement stablecoin in the demo
  const Token = await ethers.getContractFactory("CargoX");
  const token = await Token.deploy();
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  console.log("CargoX (CGX) deployed to     :", tokenAddr);

  // 2. Escrow V2 — arbiter defaults to deployer (replace with a multisig/DAO in production)
  const arbiter = process.env.ARBITER_ADDRESS || deployer.address;
  const Escrow = await ethers.getContractFactory("FreightEscrowV2");
  const escrow = await Escrow.deploy(tokenAddr, arbiter);
  await escrow.waitForDeployment();
  const escrowAddr = await escrow.getAddress();
  console.log("FreightEscrowV2 deployed to   :", escrowAddr);
  console.log("Arbiter                       :", arbiter);

  // 3. Authorize extra oracles + raise threshold to demonstrate M-of-N (optional)
  const extra = (process.env.EXTRA_ORACLES || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => ethers.isAddress(s));

  for (const o of extra) {
    const tx = await escrow.setOracle(o, true);
    await tx.wait();
    console.log("Authorized oracle             :", o);
  }
  if (extra.length > 0 && process.env.REQUIRED_CONFIRMATIONS) {
    const m = Number(process.env.REQUIRED_CONFIRMATIONS);
    const tx = await escrow.setRequiredConfirmations(m);
    await tx.wait();
    console.log("Required confirmations (M)    :", m, "of", extra.length + 1);
  }

  console.log("\n── Copy into your env ─────────────────────────────────────────");
  console.log(`NEXT_PUBLIC_CONTRACT_ADDRESS=${escrowAddr}`);
  console.log(`NEXT_PUBLIC_TOKEN_ADDRESS=${tokenAddr}`);
  console.log(`CONTRACT_ADDRESS=${escrowAddr}   # server oracle route`);
  console.log("───────────────────────────────────────────────────────────────");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
