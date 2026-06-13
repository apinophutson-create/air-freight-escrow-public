const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();

  console.log("════════════════════════════════════════");
  console.log("  Deploy CargoX (CGX) Token");
  console.log("════════════════════════════════════════");
  console.log("Deployer :", deployer.address);
  console.log(
    "Balance  :",
    ethers.formatEther(await ethers.provider.getBalance(deployer.address)),
    "ETH\n"
  );

  console.log("Deploying CargoX token...");
  const CargoX = await ethers.getContractFactory("CargoX");
  const token = await CargoX.deploy();
  await token.waitForDeployment();

  const address = await token.getAddress();
  const supply = await token.totalSupply();

  console.log("\n✅ CargoX deployed!");
  console.log("────────────────────────────────────────");
  console.log("Token Address :", address);
  console.log("Name          :", await token.name());
  console.log("Symbol        :", await token.symbol());
  console.log("Decimals      :", await token.decimals());
  console.log("Total Supply  :", ethers.formatEther(supply), "CGX");
  console.log("Owner         :", await token.owner());
  console.log("────────────────────────────────────────");
  console.log("\n🔍 ดูบน Etherscan:");
  console.log(`https://sepolia.etherscan.io/token/${address}`);
  console.log("\n📋 เพิ่มลงใน MetaMask:");
  console.log("  Token Address :", address);
  console.log("  Symbol        : CGX");
  console.log("  Decimals      : 18");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
