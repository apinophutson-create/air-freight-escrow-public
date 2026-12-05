// Stateful property-based test of fund conservation and liveness (review comment #14).
//
// A seeded random walk drives the escrow through interleaved lifecycles of several shipments
// (create, submit, attest, confirm, timeout, withdraw, owner fee withdrawal, time warps, ETA
// extensions, oracle-set changes). After EVERY step it checks, against the actual token balance:
//
//   P1 Solvency      balanceOf(escrow) >= Σ gross of open shipments + Σ pendingWithdrawals(users)
//   P2 Exactness     (V3) balanceOf(escrow) == totalEscrowed + totalOwed + accruedFees
//   P3 Supply        Σ balances of all actors + balanceOf(escrow) is constant (nothing minted/lost)
//   P4 Single settle each shipment emits at most one PaymentReleased/Refunded, and terminal
//                    states never change
//   P5 Liveness      once an open shipment's deadline has passed, claimTimeout succeeds
//
// The same harness is run against the deployed V2 design to show that it finds the fee-stranding
// defect (F1) automatically, and against V3 to show that no property is violated.
//
// Data rationale: amounts are drawn uniformly from 1 base unit to 50,000 mUSDC so that both the
// zero-fee truncation region (< 200 units) and realistic SME charges are visited; time warps of
// 0–4 days are of the same order as the ETA horizon (0.5–6 days) and the grace periods, so that
// deadlines are frequently crossed; 5 seeds × 250 steps keeps the run under a few seconds.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86400;
const OPEN = new Set([0n, 1n]);
const TERMINAL = new Set([3n, 4n]);

async function setup(version) {
  const signers = await ethers.getSigners();
  const [owner, ...rest] = signers;
  const payers = rest.slice(0, 3), payees = rest.slice(3, 6), oracles = rest.slice(6, 10), stranger = rest[10];
  let token, escrow;
  if (version === "V2") {
    token = await (await ethers.getContractFactory("CargoX")).deploy();
    escrow = await (await ethers.getContractFactory("FreightEscrowV2")).deploy(await token.getAddress());
  } else {
    token = await (await ethers.getContractFactory("MockUSDC")).deploy();
    escrow = await (await ethers.getContractFactory("FreightEscrowV3"))
      .deploy(await token.getAddress(), oracles.slice(0, 3).map((o) => o.address), 2);
  }
  for (const p of payers) {
    await token.mint(p.address, 10n ** 12n * 10n ** 6n);
    await token.connect(p).approve(await escrow.getAddress(), ethers.MaxUint256);
  }
  const actors = [owner, ...payers, ...payees, ...oracles, stranger];
  return { version, token, escrow, owner, payers, payees, oracles, stranger, actors };
}

async function deadlineOf(ctx, awb, s) {
  if (ctx.version === "V2") return s.createdAt + BigInt(7 * DAY);
  return ctx.escrow.refundDeadline(awb);
}

async function checkProperties(ctx, model, step) {
  const { token, escrow, actors } = ctx;
  const bal = await token.balanceOf(await escrow.getAddress());
  let openGross = 0n;
  for (const awb of model.awbs) {
    const s = await escrow.getShipment(awb);
    if (OPEN.has(s.status)) openGross += s.amount + s.platformFee;
    const prev = model.status.get(awb);
    if (prev !== undefined && TERMINAL.has(prev)) {
      expect(s.status, `P4 terminal state changed for ${awb} at step ${step}`).to.equal(prev);
    }
    model.status.set(awb, s.status);
  }
  let owedUsers = 0n;
  for (const a of actors) {
    if (a.address === ctx.owner.address) continue;
    owedUsers += await escrow.pendingWithdrawals(a.address);
  }
  if (bal < openGross + owedUsers) {
    return `P1 solvency violated at step ${step}: balance ${bal} < open ${openGross} + owed ${owedUsers}`;
  }
  if (ctx.version === "V3") {
    expect(bal, `P2 exactness at step ${step}`).to.equal(await escrow.totalLiabilities());
  }
  let supply = bal;
  for (const a of actors) supply += await token.balanceOf(a.address);
  expect(supply, `P3 supply at step ${step}`).to.equal(model.supply);
  for (const [awb, n] of model.settlements) {
    expect(n, `P4 settled more than once: ${awb}`).to.be.at.most(1);
  }
  return null;
}

async function run(version, seed, steps) {
  const ctx = await setup(version);
  const { token, escrow, owner, payers, payees, oracles, stranger, actors } = ctx;
  const rnd = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const model = { awbs: [], status: new Map(), settlements: new Map(), supply: 0n, released: 0, refunded: 0, dueChecks: 0 };
  const found = { p1: null, p5: null };   // first step at which each property was violated
  for (const a of actors) model.supply += await token.balanceOf(a.address);
  model.supply += await token.balanceOf(await escrow.getAddress());

  const countSettle = async (tx) => {
    const rc = await tx.wait();
    for (const log of rc.logs) {
      let ev; try { ev = escrow.interface.parseLog(log); } catch { continue; }
      if (ev && (ev.name === "PaymentReleased" || ev.name === "Refunded")) {
        const key = ev.args[0].hash;                 // indexed string topic
        model.settlements.set(key, (model.settlements.get(key) || 0) + 1);
        if (ev.name === "PaymentReleased") model.released++; else model.refunded++;
      }
    }
  };
  const tryTx = async (p) => { try { const tx = await p; await countSettle(tx); return true; } catch { return false; } };

  for (let step = 0; step < steps; step++) {
    const r = rnd();
    const awb = model.awbs.length ? pick(model.awbs) : null;
    if (r < 0.22 || !awb) {
      const id = `S${seed}-${model.awbs.length}`;
      const payer = pick(payers), payee = pick(payees);
      const amount = BigInt(1 + Math.floor(rnd() * 50_000 * 1e6));
      const now = BigInt(await time.latest());
      const ok = version === "V2"
        ? await tryTx(escrow.connect(payer).createShipment(id, payee.address, "F", "BKK", "SIN", "c", amount))
        : await tryTx(escrow.connect(payer).createShipment(id, payee.address, "F", "BKK", "SIN", "c", amount,
            now + BigInt(Math.floor(DAY / 2 + rnd() * 5.5 * DAY))));
      if (ok) model.awbs.push(id);
    } else if (r < 0.34) {
      const s = await escrow.getShipment(awb);
      await tryTx(escrow.connect(payees.find((p) => p.address === s.forwarderA) || stranger)
        .submitAWB(awb, ethers.id("doc-" + awb)));
    } else if (r < 0.50) {
      const signer = version === "V2" ? (rnd() < 0.8 ? owner : stranger) : pick(oracles.concat([stranger]));
      await tryTx(escrow.connect(signer).attestRCF(awb));
    } else if (r < 0.55) {
      const s = await escrow.getShipment(awb);
      await tryTx(escrow.connect(payers.find((p) => p.address === s.forwarderB)).confirmByForwarderB(awb));
    } else if (r < 0.68) {
      // P5 liveness: attempt a timeout; if the deadline has passed it MUST succeed
      const s = await escrow.getShipment(awb);
      const caller = version === "V2" ? payers.find((p) => p.address === s.forwarderB) : pick(actors);
      const now = BigInt(await time.latest()) + 1n;
      const due = OPEN.has(s.status) && now >= (await deadlineOf(ctx, awb, s));
      const ok = await tryTx(escrow.connect(caller).claimTimeout(awb));
      if (due) model.dueChecks++;
      if (due && !ok && !found.p5) found.p5 = `P5 liveness violated at step ${step}: refund of ${awb} reverted after its deadline`;
    } else if (r < 0.80) {
      await tryTx(escrow.connect(pick(actors)).withdraw());
    } else if (r < 0.86) {
      await tryTx(escrow.connect(owner).withdrawFees());
    } else if (r < 0.95) {
      await time.increase(Math.floor(rnd() * 4 * DAY));
    } else if (version === "V3" && r < 0.975) {
      const s = await escrow.getShipment(awb);
      await tryTx(escrow.connect(payers.find((p) => p.address === s.forwarderB))
        .extendEta(awb, s.eta + BigInt(Math.floor(1 + rnd() * 2 * DAY))));   // may exceed the bound and revert
    } else if (version === "V3") {
      // governance: add the 4th oracle or remove a random one, through the timelock
      const o = pick(oracles);
      const on = !(await escrow.isOracle(o.address));
      const id = await escrow.setOracleActionId(o.address, on);
      if (await tryTx(escrow.connect(owner).queueSetOracle(o.address, on))) {
        await time.increase(2 * DAY);
        if (!(await tryTx(escrow.connect(owner).setOracle(o.address, on)))) await tryTx(escrow.connect(owner).cancelGovAction(id));
      }
    }
    const v = await checkProperties(ctx, model, step);
    if (v && !found.p1) found.p1 = v;
    if (found.p1 && found.p5) break;     // both properties of interest already violated
  }
  return { violation: found.p1 || found.p5, ...found, shipments: model.awbs.length, released: model.released, refunded: model.refunded, dueChecks: model.dueChecks };
}

describe("Invariant: fund conservation & liveness (stateful fuzz)", function () {
  this.timeout(600000);
  const SEEDS = [1, 2, 3, 4, 5];
  const STEPS = 250;

  for (const seed of SEEDS) {
    it(`V3 holds P1–P5 over ${STEPS} random steps (seed ${seed})`, async () => {
      const res = await run("V3", seed, STEPS);
      expect(res.violation).to.equal(null);
      console.log(`      seed ${seed}: ${res.shipments} shipments, ${res.released} released, ${res.refunded} refunded, ${res.dueChecks} post-deadline refund checks, no violation`);
    });
  }

  // P1 fails on V2 as soon as the owner withdraws the fee of an open shipment (the insolvency itself);
  // P5 fails later, only if a refund of an under-funded shipment is attempted before enough new fees
  // have accrued to mask the underflow. Both first-violation steps are reported.
  it("V2 (deployed design): the harness finds counterexamples", async () => {
    let anyP1 = false;
    for (const seed of SEEDS) {
      const res = await run("V2", seed, STEPS);
      console.log(`      seed ${seed}: ${res.p1 || "P1 not violated"} | ${res.p5 || "P5 not violated"}`);
      anyP1 = anyP1 || !!res.p1;
    }
    expect(anyP1).to.equal(true);
  });
});
