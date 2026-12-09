# Cost-estimate assumptions and sources

This note documents the inputs behind the cost results in Section 5.4, Table 6, Table 7, Figure 4 and the abstract. All results are produced by `scripts/cost_model.py`; raw outputs are in `reports/cost-model.json` (V3 gas) and `reports/cost-model-v2.json` (V2 gas).

## 1. Escrow (proposed system)

| Parameter | Value | Source |
|---|---|---|
| Lifecycle gas, V2 (G) | 683,165 gas | `reports/lifecycle-gas.json`, measured on a fresh Hardhat network |
| Lifecycle gas, V3 (G) | 598,236 gas | `reports/lifecycle-gas.json` |
| Gas price (p) | 0.01, 1, 5, 20, 50, 100 gwei | Illustrative grid; 0.01 gwei represents a Layer-2 rollup |
| ETH price (E) | USD 2,000 / 3,000 / 5,000 | Illustrative grid; USD 3,000 used in the text |
| Platform fee (β) | 0.5% of the amount | Contract constant `PLATFORM_FEE_BPS = 50` |
| Gas cost in USD | G × p × 10⁻⁹ × E | Equation (5) |

Excluded (favoring the incumbents): stablecoin conversion spreads, cost of capital locked in escrow, oracle operating cost, Layer-2 data-availability fee. Gas figures follow the mainnet schedule in force at the time of writing; under the Glamsterdam schedule active on Sepolia a V3 lifecycle used 1,555,006 gas (`reports/latency-sepolia-summary.json`).

## 2. Letter of credit — published Thai bank tariff

Source: Kasikornbank, *Fees for international trade products*, Announcement No. Or 029/2569, effective 1 October 2026.

| Item | Tariff | Payer |
|---|---|---|
| Import L/C issuing commission | 0.25% per 90 days, minimum THB 1,000 | Applicant |
| SWIFT message for issuance | THB 1,000 | Applicant |
| Export L/C advising | THB 800 | Beneficiary |
| Commission in lieu of exchange | 0.125%, minimum THB 1,000 (lower minimum and THB 2,000 cap for SMEs) | Beneficiary |

Conversion: THB 33 = USD 1. Combined ad-valorem rate 0.375%; flat charges THB 1,800 ≈ USD 55; minimums apply at low values.

Derived results:
- Cost at USD 2,000 / 10,000 / 50,000 ≈ USD 115 / 115 / 242 (Table 7).
- Break-even with the escrow on Layer-2 (gas ≈ 0): 0.005 α = 0.00375 α + 55 ⇒ α ≈ USD 44,000.
- On Layer-1 at 20 gwei and ETH = USD 3,000: α ≈ USD 17,500 (V2) or USD 19,600 (V3).

The USD 44,000 threshold therefore depends on this tariff, the exchange rate and the 0.5% platform fee; a platform fee below the bank's 0.25% issuing commission would make the escrow cheaper at every value.

Illustrative L/C parameters for Figure 4 and inequality (7): commission λ = 0.75% or 1.5%, minimum f_min = USD 100, document and courier charges d = USD 50.

## 3. Escrow agent

Source: Escrow.com, *Fees for transactions in US dollars*, retrieved 16 November 2026.

| Item | Fee |
|---|---|
| Transactions up to USD 5,000 | 2.6% (minimum USD 50) |
| USD 5,000.01–50,000 | 2.4% (minimum USD 130) |
| International wire into escrow | USD 25 |
| Disbursement outside the United States | USD 20 |

Derived cost at USD 2,000 / 10,000 / 50,000 ≈ USD 97 / 285 / 1,245 (Table 7).

## 4. SWIFT prepayment

Source: Kasikornbank (2026), outward remittance: THB 500 (≈ USD 15) per transfer, before correspondent and exchange charges.

## 5. Timing results

The 12.7 s time to credit the payee is the median over ten V3 lifecycles on the Ethereum Sepolia testnet on 17 November 2026 (range 11.0–36.1 s), measured from the first oracle attestation to the release event. Raw data: `reports/latency-sepolia.csv`; summary: `reports/latency-sepolia-summary.json`; script: `scripts/measureLatency.js`. The figure excludes the carrier's posting delay and oracle polling.
