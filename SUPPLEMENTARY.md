# Supplementary material — oracle-triggered escrow for air-freight settlement

Contents
- `contracts/FreightEscrowV2.sol` — the contract deployed and verified on Ethereum Sepolia (first iteration).
- `contracts/FreightEscrowV3.sol` — the revised contract implementing the six requirements (second iteration), deployed and verified on Ethereum Sepolia.
- `contracts/MockUSDC.sol` (CGX, 18 decimals), `contracts/tokens/MockUSDC.sol` (mUSDC, 6 decimals), `contracts/mocks/FeeOnTransferToken.sol` — test tokens.
- `test/` — unit tests (V2: 22, V3: 46), regression tests reproducing the V2 defects (`test/v2-findings/`), and the stateful property-based harness (`test/invariant/`).
- `scripts/deployV3.js` — deployment of FreightEscrowV3 with mUSDC.
- `scripts/measureLifecycleGas.js`, `scripts/measureLatency.js`, `scripts/cost_model.py` — gas, latency (simulated or on Sepolia) and cost model.
- `reports/` — raw outputs: Slither and Aderyn, coverage, gas, latency (simulated: `latency-hardhat.*`; Sepolia: `latency-sepolia.*`), cost model, invariant runs.
- Legacy contracts (`FreightEscrow.sol`, `FreightEscrowToken.sol`, `EscrowVault.sol`) are earlier prototypes outside the scope of the paper.

Deployments on Ethereum Sepolia (chain id 11155111)

| Contract | Address |
|---|---|
| FreightEscrowV2 | `0x3818933C92dd9Bc251D40eF78988C2DCf600CC32` |
| CGX (18-decimal test token, V2) | `0x05d1E1322f3Fa137bCa9cdc73604b6CD4bc3d44c` |
| FreightEscrowV3 (M = 2 of N = 3) | `0x8f8Bb7E99F98cCC378558E6E485E5906935b5841` |
| mUSDC (6-decimal test token, V3) | `0x7a1c596C749DAFBF072B39c4af581649D4B62286` |

V3 oracle set: `0xFbdBF860eE303C8cB65B99fAB24E75C04Ea9b91a`, `0x7aed7D728820Fa52553A989ceb3525D7033cDDC5`, `0xD332199E375EEe3CB6F55793a3162Ac6E02552b2`.

Sepolia latency (V3, 10 lifecycles, 17 November 2026; medians, ranges in parentheses): lock 21.0 s (13.9–34.7), release after first attestation 12.7 s (11.0–36.1), payout 29.8 s (24.0–48.3), whole on-chain sequence 65.7 s (50.4–86.9), finality of the releasing block 1,124 s (796–1,129). Gas per lifecycle on Sepolia was 1,555,006 (1,734,424 for the first), higher than the Hardhat figures because Sepolia runs the Glamsterdam gas schedule (EIP-8037/8038); the Hardhat figures follow the schedule in force on mainnet at the time of writing.

Reproduce (Node.js 18+, Python 3 with matplotlib for the cost model)
```
npm ci
npx hardhat test                       # all tests
npx hardhat coverage                   # coverage
npx hardhat run scripts/measureLifecycleGas.js
npx hardhat run scripts/measureLatency.js     # simulated 12-s slot network
# on Sepolia: set SEPOLIA_RPC_URL, keys, ESCROW, TOKEN and LIFECYCLES in .env, then
npx hardhat run scripts/measureLatency.js --network sepolia
CONTRACT=V2 python3 scripts/cost_model.py     # cost model and figure (V2 gas)
python3 scripts/cost_model.py                 # same with V3 gas
```
No private keys are included; deployment scripts read them from a local `.env` (see `.env.example`).
