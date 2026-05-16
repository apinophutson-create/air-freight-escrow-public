const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();

  console.log("Deploying FreightEscrow with account:", deployer.address);
  console.log("Account balance:", ethers.formatEther(await ethers.provider.getBalance(deployer.address)), "ETH\n");

  const FreightEscrow = await ethers.getContractFactory("FreightEscrow");
  const contract = await FreightEscrow.deploy();
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  console.log("FreightEscrow deployed to:", address);
  console.log("\nCopy this address to your .env and frontend config:");
  console.log(`CONTRACT_ADDRESS=${address}`);
  console.log(`NEXT_PUBLIC_CONTRACT_ADDRESS=${address}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
