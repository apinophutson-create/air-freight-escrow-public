/**
 * Redeploy ONLY FreightEscrowV2, reusing the existing CargoX (CGX) token so that
 * users keep their CGX balances and MetaMask imports.
 *
 *   npx hardhat run scripts/redeployEscrow.js --network sepolia
 */
const { ethers } = require("hardhat");

const TOKEN = "0x05d1E1322f3Fa137bCa9cdc73604b6CD4bc3d44c"; // existing CargoX (CGX)

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deployer:", deployer.address);
  console.log("Reusing CGX token:", TOKEN, "\n");

  const Escrow = await ethers.getContractFactory("FreightEscrowV2");
  const escrow = await Escrow.deploy(TOKEN);
  await escrow.waitForDeployment();
  const addr = await escrow.getAddress();

  console.log("FreightEscrowV2 (no-dispute) deployed to:", addr);
  console.log("\n── Update env (Vercel + local) ───────────────────────────────");
  console.log(`NEXT_PUBLIC_CONTRACT_ADDRESS=${addr}`);
  console.log(`NEXT_PUBLIC_TOKEN_ADDRESS=${TOKEN}   (unchanged)`);
  console.log("──────────────────────────────────────────────────────────────");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
