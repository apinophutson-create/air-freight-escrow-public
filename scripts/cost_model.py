"""
Total-cost model of the escrow against a Letter of Credit (review comment #10; Section V-C).

    C_escrow(a) = G * p * E + (beta / MAX_BPS) * a
    C_LC(a)     = max(f_min, lam * a) + d

Escrow is no more expensive than the L/C at EVERY shipment value a > 0 iff
    beta/MAX_BPS < lam   and   G*p*E < d + f_min * (1 - (beta/MAX_BPS) / lam)
because C_LC - C_escrow is minimised at the kink a* = f_min / lam. When the second condition
fails, the escrow is MORE expensive on the interval
    ( (f_min + d - G*p*E) / b ,  (G*p*E - d) / (lam - b) ),   b = beta/MAX_BPS.

Usage:  python scripts/cost_model.py              -> V3 gas: reports/cost-model.json, figures/fig-breakeven.png
        CONTRACT=V2 python scripts/cost_model.py  -> V2 gas: reports/cost-model-v2.json, figures/fig-breakeven-v2.png

ASSUMED PARAMETERS (not measured) and why:
  G       measured lifecycle gas from reports/lifecycle-gas.json (V3, M = 2, first shipment),
          falling back to 594,696 if the file is absent.
  beta    50 bps, the contract constant PLATFORM_FEE_BPS.
  lam     75 and 150 bps: the low and high ends of the L/C issuance-commission range the
          manuscript already uses; real tariffs vary by bank, tenor and client rating.
  f_min   USD 100: the lower end of the "one to two hundred USD" minimum the manuscript cites;
          the LOWER minimum is the conservative choice, since it makes the L/C cheaper.
  d       USD 50: document handling plus international courier of the original documents,
          an assumed round figure; discrepancy and amendment fees are excluded (conservative).
  p, E    gas-price regimes 0.01 gwei (Layer-2), 5 / 20 / 50 / 100 gwei (Layer-1) and ETH at
          USD 2,000 / 3,000 / 5,000, the grid of Table VI.
  a range USD 500 – 100,000: the escrow settles the forwarder-to-forwarder FREIGHT CHARGE, not
          the goods value; at roughly USD 3–8 per kg this spans ~100 kg to ~15 t consignments.
"""
import json
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
REPORTS = os.path.join(ROOT, "reports")
os.makedirs(os.path.join(REPORTS, "figures"), exist_ok=True)

try:
    with open(os.path.join(REPORTS, "lifecycle-gas.json")) as f:
        gas = json.load(f)
    G_V3 = gas["V3"]["first"]["total"]
    G_V2 = gas["V2"]["first"]["total"]
except FileNotFoundError:
    G_V3, G_V2 = 594_696, 683_165

CONTRACT = os.environ.get("CONTRACT", "V3").upper()
G = G_V2 if CONTRACT == "V2" else G_V3
SUFFIX = "-v2" if CONTRACT == "V2" else ""

B = 50 / 10_000
F_MIN, D = 100.0, 50.0
LAMBDAS = [0.0075, 0.015]
GWEI = [0.01, 1, 5, 20, 50, 100]
ETH = [2000, 3000, 5000]


def gas_usd(g, gwei, eth):
    return g * gwei * 1e-9 * eth


def c_escrow(a, g, gwei, eth):
    return gas_usd(g, gwei, eth) + B * a


def c_lc(a, lam):
    return np.maximum(F_MIN, lam * a) + D


def dominance(g, gwei, eth, lam):
    flat = gas_usd(g, gwei, eth)
    threshold = D + F_MIN * (1 - B / lam)
    dominates = B < lam and flat < threshold
    loss = None
    if not dominates and B < lam:
        lo = max((F_MIN + D - flat) / B, 0.0)
        hi = (flat - D) / (lam - B)
        if hi > lo:
            loss = [round(lo), round(hi)]
    return {"gas_usd": round(flat, 3), "threshold_usd": round(threshold, 2),
            "escrow_never_dearer": dominates, "escrow_dearer_on_usd_interval": loss}


results = {"assumptions": {"contract": CONTRACT, "G": G, "G_V3": G_V3, "G_V2": G_V2, "beta": B, "f_min": F_MIN, "d": D,
                           "lambdas": LAMBDAS, "alpha_range_usd": [500, 100_000]},
           "sensitivity_gas_usd": {}, "dominance": []}
for gw in GWEI:
    results["sensitivity_gas_usd"][str(gw)] = {str(e): round(gas_usd(G, gw, e), 3) for e in ETH}
for lam in LAMBDAS:
    for gw in GWEI:
        for e in ETH:
            row = dominance(G, gw, e, lam)
            row.update({"lambda": lam, "gwei": gw, "eth_usd": e})
            results["dominance"].append(row)

# also check the claim as written in the v5 manuscript for the V2 gas figure
results["v5_claim_check"] = {
    "condition_as_written": "beta/MAX_BPS < lam and G*p*E < f_min + d",
    "counterexample": {"lambda": 0.0075, "gwei": 50, "eth_usd": 3000, **dominance(G_V2, 50, 3000, 0.0075),
                       "satisfies_condition_as_written": gas_usd(G_V2, 50, 3000) < F_MIN + D},
}

with open(os.path.join(REPORTS, f"cost-model{SUFFIX}.json"), "w") as f:
    json.dump(results, f, indent=2)

# ── Figure: total cost vs shipment value ────────────────────────────────────
a = np.logspace(np.log10(500), np.log10(100_000), 400)
fig, ax = plt.subplots(figsize=(7.0, 4.2), dpi=200)
ax.plot(a, c_lc(a, 0.0075), color="#1f3b73", lw=2.0, label="Letter of credit, λ = 0.75%")
ax.plot(a, c_lc(a, 0.015), color="#1f3b73", lw=2.0, ls="--", label="Letter of credit, λ = 1.5%")
styles = [(0.01, "#2a9d8f", "-", "Escrow, Layer-2 (0.01 gwei)"),
          (20, "#e9a23b", "-", "Escrow, L1 20 gwei"),
          (50, "#d1495b", "-", "Escrow, L1 50 gwei"),
          (100, "#8c2f39", ":", "Escrow, L1 100 gwei")]
for gw, col, ls, lab in styles:
    ax.plot(a, c_escrow(a, G, gw, 3000), color=col, lw=1.8, ls=ls, label=lab)
loss = dominance(G, 50, 3000, 0.0075)["escrow_dearer_on_usd_interval"]
if loss:
    ax.axvspan(loss[0], loss[1], color="#d1495b", alpha=0.12, lw=0)
    ax.annotate("escrow dearer than a\n0.75% L/C at 50 gwei", xy=(np.sqrt(loss[0] * loss[1]), 160),
                xytext=(22000, 25), fontsize=7.5, arrowprops=dict(arrowstyle="->", lw=0.8))
ax.set_xscale("log")
ax.set_yscale("log")
ax.set_xlabel("Freight charge settled, α (USD)")
ax.set_ylabel("Total cost to the parties (USD)")
ax.set_title(f"Total cost vs. shipment value ({CONTRACT}; ETH = USD 3,000; G = {G:,} gas; β = 0.5%)", fontsize=9)
ax.grid(True, which="both", lw=0.3, alpha=0.5)
ax.legend(fontsize=7, loc="upper left", frameon=False)
fig.tight_layout()
fig.savefig(os.path.join(REPORTS, "figures", f"fig-breakeven{SUFFIX}.png"))

print(json.dumps({k: results[k] for k in ("assumptions", "v5_claim_check")}, indent=2))
for lam in LAMBDAS:
    for gw in GWEI:
        r = dominance(G, gw, 3000, lam)
        print(f"lam={lam:.4f} gwei={gw:>6} gas=${r['gas_usd']:>8.2f} threshold=${r['threshold_usd']:>7.2f} "
              f"never_dearer={r['escrow_never_dearer']!s:5} dearer_on={r['escrow_dearer_on_usd_interval']}")
