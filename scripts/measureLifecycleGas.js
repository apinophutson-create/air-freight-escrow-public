/**
 * Like-for-like lifecycle gas of FreightEscrowV2 (deployed) vs FreightEscrowV3 (revised).
 *
 *   npx hardhat run scripts/measureLifecycleGas.js            (in-process Hardhat network)
 *
 * The same AWB, route and description strings are used for both versions. Each lifecycle is
 * measured twice: "first" (first shipment on a fresh contract, cold aggregate counters) and
 * "steady" (a later shipment by a payer and payee that have transacted before), because the
 * first-ever write of an aggregate slot costs 20,000 gas more than later writes.
 * V2 is measured in its deployed configuration (M = 1, one attestRCF); V3 in its minimum
 * admissible configuration (M = 2, two attestRCF calls by distinct oracles).
 * Output: reports/lifecycle-gas.json and a markdown table on stdout.
 */
const { ethers } = require("hardhat");
const fs = require("fs");

const STR = { flight: "TG401", origin: "BKK", dest: "SIN", cargo: "Electronics - 100kg" };

async function gasOf(txPromise) {
  const rc = await (await txPromise).wait();
  return Number(rc.gasUsed);
}

async function lifecycle(version, escrow, token, B, A, oracles, awb, approve) {
  const amount = version === "V2" ? ethers.parseUnits("1000", 18) : ethers.parseUnits("1000", 6);
  const g = {};
  g.approve = approve ? await gasOf(token.connect(B).approve(await escrow.getAddress(), amount)) : 0;
  const eta = BigInt((await ethers.provider.getBlock("latest")).timestamp) + 2n * 86400n;
  g.createShipment = version === "V2"
    ? await gasOf(escrow.connect(B).createShipment(awb, A.address, STR.flight, STR.origin, STR.dest, STR.cargo, amount))
    : await gasOf(escrow.connect(B).createShipment(awb, A.address, STR.flight, STR.origin, STR.dest, STR.cargo, amount, eta));
  g.submitAWB = await gasOf(escrow.connect(A).submitAWB(awb, ethers.id("e-AWB " + awb)));
  g.attestRCF = [];
  for (const o of oracles) g.attestRCF.push(await gasOf(escrow.connect(o).attestRCF(awb)));
  g.withdraw = await gasOf(escrow.connect(A).withdraw());
  g.total = g.approve + g.createShipment + g.submitAWB + g.attestRCF.reduce((a, b) => a + b, 0) + g.withdraw;
  return g;
}

async function main() {
  const [owner, A, B, o1, o2, o3] = await ethers.getSigners();
  const out = {};

  // V2 — deployed configuration
  {
    const token = await (await ethers.getContractFactory("CargoX")).deploy();
    const escrow = await (await ethers.getContractFactory("FreightEscrowV2")).deploy(await token.getAddress());
    const dep = await escrow.deploymentTransaction().wait();
    await token.mint(B.address, ethers.parseUnits("100000", 18));
    out.V2 = {
      deploy: Number(dep.gasUsed),
      first:  await lifecycle("V2", escrow, token, B, A, [owner], "AWB-0001", true),
      steady: await lifecycle("V2", escrow, token, B, A, [owner], "AWB-0002", true),
    };
  }
  // V3 — M = 2 of N = 3 (the contract requires N >= M + 1); two attestations reach the quorum
  {
    const token = await (await ethers.getContractFactory("MockUSDC")).deploy();
    const escrow = await (await ethers.getContractFactory("FreightEscrowV3"))
      .deploy(await token.getAddress(), [o1.address, o2.address, o3.address], 2);
    const dep = await escrow.deploymentTransaction().wait();
    await token.mint(B.address, ethers.parseUnits("100000", 6));
    out.V3 = {
      deploy: Number(dep.gasUsed),
      first:  await lifecycle("V3", escrow, token, B, A, [o1, o2], "AWB-0001", true),
      steady: await lifecycle("V3", escrow, token, B, A, [o1, o2], "AWB-0002", true),
    };
  }

  fs.mkdirSync("reports", { recursive: true });
  fs.writeFileSync("reports/lifecycle-gas.json", JSON.stringify(out, null, 2));

  const row = (k, f) => `| ${k} | ${f(out.V2.first)} | ${f(out.V2.steady)} | ${f(out.V3.first)} | ${f(out.V3.steady)} |`;
  console.log("| Operation | V2 first | V2 steady | V3 first | V3 steady |");
  console.log("|---|---:|---:|---:|---:|");
  console.log(row("approve", (g) => g.approve));
  console.log(row("createShipment", (g) => g.createShipment));
  console.log(row("submitAWB", (g) => g.submitAWB));
  console.log(row("attestRCF (each)", (g) => g.attestRCF.join(" + ")));
  console.log(row("withdraw", (g) => g.withdraw));
  console.log(row("**lifecycle total**", (g) => g.total));
  console.log(`| deployment | ${out.V2.deploy} | | ${out.V3.deploy} | |`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
