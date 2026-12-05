/**
 * Settlement-latency harness for FreightEscrowV3 (review comment #9).
 *
 * Runs N complete escrow lifecycles and records, for every transaction, the CONFIRMATION LATENCY
 * seen by the client: local wall-clock time from submission until the receipt (one confirmation)
 * is observed. Block timestamps are also logged but not used, because they have one-second
 * resolution and would understate latency by up to a second. Per lifecycle
 * it derives three intervals that matter to the parties:
 *
 *   lock     approve submitted -> createShipment included   (B starts paying -> A can verify funds)
 *   release  first attestRCF submitted -> last of the M attestations included (RCF observed -> A credited)
 *   payout   first attestRCF submitted -> withdraw included                     (RCF observed -> A holds tokens)
 * The M oracles submit concurrently, as independently operated attestors would.
 *
 * and, on a real network, the FINALITY latency of the releasing transaction (time until the
 * block is covered by the chain's "finalized" tag). Physical transit time and the oracle's
 * polling of the airline API are deliberately excluded: they are properties of the corridor and
 * of the oracle deployment, not of the settlement mechanism.
 *
 * MODES
 *   Simulation (default, in-process Hardhat network):
 *       LIFECYCLES=50 SLOT_SECONDS=12 npx hardhat run scripts/measureLatency.js
 *     Interval mining with a fixed 12-s slot reproduces the block cadence of post-merge Ethereum
 *     and Sepolia; lifecycles run concurrently with random start offsets inside one slot so that
 *     submissions fall at uniformly distributed phases of the slot. This is a SIMULATION: it has
 *     no mempool competition, no fee-market delay and no reorgs, so it measures the protocol's
 *     floor (sequential transactions x slot time), not field performance.
 *
 *   Sepolia (real measurement):
 *       LIFECYCLES=30 ESCROW=0x... TOKEN=0x... npx hardhat run scripts/measureLatency.js --network sepolia
 *     Requires funded keys in .env: PRIVATE_KEY (payer B), PAYEE_PRIVATE_KEY (A),
 *     ORACLE1_PRIVATE_KEY, ORACLE2_PRIVATE_KEY (authorised in the escrow's oracle set, M = 2).
 *     Lifecycles run sequentially to avoid nonce contention between shared keys.
 *
 * Output: reports/latency-<network>.csv and reports/latency-<network>-summary.json
 */
const { ethers, network } = require("hardhat");
const fs = require("fs");

const LIFECYCLES = Number(process.env.LIFECYCLES || 50);
const SLOT = Number(process.env.SLOT_SECONDS || 12);
const SEED = Number(process.env.SEED || 20261010);
const SIM = network.name === "hardhat";

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function quantile(xs, q) {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

async function send(label, fn, rec) {
  const submitted = Date.now() / 1000;
  const tx = await fn();
  const rc = await tx.wait();
  const included = Date.now() / 1000;
  const blk = await ethers.provider.getBlock(rc.blockNumber);
  rec.push({ label, submitted, included, blockTimestamp: blk.timestamp, block: rc.blockNumber, gas: Number(rc.gasUsed), hash: rc.hash });
  return rc;
}

async function waitFinalized(blockNumber) {
  for (;;) {
    const f = await ethers.provider.getBlock("finalized");
    if (f && f.number >= blockNumber) return Date.now() / 1000;
    await sleep(15000);
  }
}

async function oneLifecycle(i, ctx) {
  const { escrow, token, B, A, oracles, amount } = ctx;
  const rec = [];
  const awb = `LAT-${SEED}-${i}-${Date.now()}`;
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  await send("approve", () => token.connect(B).approve(escrow.target, amount), rec);
  await send("createShipment", () => escrow.connect(B).createShipment(
    awb, A.address, "TG401", "BKK", "SIN", "latency test", amount, BigInt(now + 2 * 86400)), rec);
  await send("submitAWB", () => escrow.connect(A).submitAWB(awb, ethers.id("e-AWB " + awb)), rec);
  // independent oracles observe RCF and submit concurrently, as separate operators would
  // An explicit gas limit is required: an estimate taken before the other attestation lands prices
  // the non-releasing path and the quorum-reaching call would then run out of gas. The limit is set well
  // above the measured cost because Sepolia's Glamsterdam gas schedule (EIP-8037/8038) raised the
  // releasing attestation from ~136k to ~517k gas; unused gas is not charged.
  const rcs = await Promise.all(oracles.map((o) =>
    send("attestRCF", () => escrow.connect(o).attestRCF(awb, { gasLimit: 1_000_000 }), rec)));
  const rcRelease = rcs.reduce((a, b) => (a.blockNumber >= b.blockNumber ? a : b));
  await send("withdraw", () => escrow.connect(A).withdraw(), rec);

  const first = (l) => rec.find((r) => r.label === l);
  const attests = rec.filter((r) => r.label === "attestRCF");
  const row = {
    lifecycle: i,
    lock_s: first("createShipment").included - first("approve").submitted,
    release_s: Math.max(...attests.map((r) => r.included)) - Math.min(...attests.map((r) => r.submitted)),
    payout_s: first("withdraw").included - Math.min(...attests.map((r) => r.submitted)),
    end_to_end_onchain_s: first("withdraw").included - first("approve").submitted,
    tx_count: rec.length,
    mean_inclusion_s: rec.reduce((a, r) => a + (r.included - r.submitted), 0) / rec.length,
    gas_total: rec.reduce((a, r) => a + r.gas, 0),
  };
  if (!SIM) row.release_finality_s = (await waitFinalized(rcRelease.blockNumber)) - Math.min(...attests.map((r) => r.submitted));
  return row;
}

async function main() {
  const rnd = mulberry32(SEED);
  let rows = [];

  if (SIM) {
    const [funder] = await ethers.getSigners();
    const token = await (await ethers.getContractFactory("MockUSDC")).deploy();
    // one independent pair of oracles per lifecycle (N = 2 x LIFECYCLES >= M + 1, M = 2) so concurrent
    // lifecycles never contend for the same oracle nonce
    const mk = async () => {
      const w = ethers.Wallet.createRandom().connect(ethers.provider);
      await network.provider.send("hardhat_setBalance", [w.address, "0x56BC75E2D63100000"]); // 100 ETH
      return w;
    };
    const parties = [];
    for (let i = 0; i < LIFECYCLES; i++) parties.push({ B: await mk(), A: await mk(), o: [await mk(), await mk()] });
    const escrow = await (await ethers.getContractFactory("FreightEscrowV3"))
      .deploy(await token.getAddress(), parties.flatMap((p) => p.o.map((w) => w.address)), 2);
    const amount = ethers.parseUnits("1000", 6);
    for (const p of parties) await token.connect(funder).mint(p.B.address, amount);

    await network.provider.send("evm_setAutomine", [false]);
    await network.provider.send("evm_setIntervalMining", [SLOT * 1000]);
    console.log(`Simulating ${LIFECYCLES} lifecycles on a ${SLOT}-s slot chain (seed ${SEED}) ...`);
    rows = await Promise.all(parties.map(async (p, i) => {
      await sleep(rnd() * SLOT * 1000);                 // uniform phase within a slot
      return oneLifecycle(i, { escrow, token, B: p.B, A: p.A, oracles: p.o, amount });
    }));
    await network.provider.send("evm_setIntervalMining", [0]);
    await network.provider.send("evm_setAutomine", [true]);
  } else {
    const p = ethers.provider;
    const B = new ethers.Wallet(process.env.PRIVATE_KEY, p);
    const A = new ethers.Wallet(process.env.PAYEE_PRIVATE_KEY, p);
    const oracles = [process.env.ORACLE1_PRIVATE_KEY, process.env.ORACLE2_PRIVATE_KEY].map((k) => new ethers.Wallet(k, p));
    const escrow = await ethers.getContractAt("FreightEscrowV3", process.env.ESCROW);
    const token = await ethers.getContractAt("MockUSDC", process.env.TOKEN);
    const amount = ethers.parseUnits(process.env.AMOUNT || "10", 6);
    for (let i = 0; i < LIFECYCLES; i++) {
      rows.push(await oneLifecycle(i, { escrow, token, B, A, oracles, amount }));
      console.log(`lifecycle ${i + 1}/${LIFECYCLES}: release ${rows[i].release_s.toFixed(1)} s`);
    }
  }

  const metrics = Object.keys(rows[0]).filter((k) => k.endsWith("_s"));
  const summary = { network: network.name, simulated: SIM, slot_seconds: SIM ? SLOT : null, seed: SEED, n: rows.length };
  for (const m of metrics) {
    const xs = rows.map((r) => r[m]);
    summary[m] = { median: +quantile(xs, 0.5).toFixed(1), p95: +quantile(xs, 0.95).toFixed(1),
                   min: +Math.min(...xs).toFixed(1), max: +Math.max(...xs).toFixed(1) };
  }
  fs.mkdirSync("reports", { recursive: true });
  const header = Object.keys(rows[0]);
  fs.writeFileSync(`reports/latency-${network.name}.csv`,
    [header.join(","), ...rows.map((r) => header.map((h) => (typeof r[h] === "number" ? +r[h].toFixed(3) : r[h])).join(","))].join("\n"));
  fs.writeFileSync(`reports/latency-${network.name}-summary.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
