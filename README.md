# Air Freight Escrow

ระบบ Escrow และปล่อยเงินอัตโนมัติสำหรับการขนส่งสินค้าทางอากาศ บนบล็อกเชน Ethereum (Sepolia Testnet)

Forwarder B (ผู้ซื้อ) ล็อก stablecoin (CGX) เข้า Smart Contract → Forwarder A (ผู้ขาย) ส่งสินค้าและออก AWB → เมื่อสายการบินบันทึกสถานะ **RCF** (สินค้าถูกขนออกจากเครื่องที่ปลายทาง) Oracle แบบ M-of-N ยืนยันแล้ว Smart Contract ปล่อยเงินให้ Forwarder A อัตโนมัติ — ไม่ต้องมีตัวกลาง

🔗 **Production:** https://air-freight-escrow.vercel.app/

👥 **ทีมที่จะพัฒนาต่อ:** เริ่มที่ [HANDOFF.md](HANDOFF.md) — วิธีรับช่วง + ข้อจำกัดที่รู้อยู่

🧪 **FreightEscrowV3 (รุ่นแก้ไขจากผลรีวิว V2) + เทสต์ + รายงานวัดผล:** ดู [SUPPLEMENTARY.md](SUPPLEMENTARY.md)

---

## โครงสร้างโปรเจกต์

```
.
├── contracts/          Smart contracts (Solidity 0.8.28)
│   ├── FreightEscrowV2.sol      ★ สัญญาหลักที่ใช้งานจริง (escrow + oracle M-of-N + timeout)
│   ├── FreightEscrowV3.sol      รุ่นแก้ไขจากผลรีวิว V2 (oracle 2-of-3, governance timelock) — deploy แล้ว แต่เว็บยังใช้ V2
│   ├── MockUSDC.sol             contract CargoX (CGX) — ERC-20 จำลอง stablecoin
│   ├── tokens/MockUSDC.sol      contract MockUSDC (mUSDC, 6 decimals) — token ของ V3
│   ├── mocks/                   token สำหรับเทสต์ (FeeOnTransferToken)
│   ├── FreightEscrow.sol        รุ่นเก่า V1 (ETH) — เก็บไว้อ้างอิง
│   ├── FreightEscrowToken.sol   รุ่นเก่า — เก็บไว้อ้างอิง
│   └── EscrowVault.sol          รุ่นทดลอง — ไม่ได้ใช้ในระบบปัจจุบัน
├── scripts/            สคริปต์ deploy contract + วัดผล
│   ├── deployV2.js              ★ deploy CargoX + FreightEscrowV2 (ใช้ตัวนี้)
│   ├── deployV3.js              deploy mUSDC + FreightEscrowV3
│   ├── measureLifecycleGas.js   วัด gas ต่อ 1 รอบ shipment
│   ├── measureLatency.js        วัด latency (จำลอง หรือบน Sepolia)
│   ├── cost_model.py            cost model + กราฟจุดคุ้มทุน
│   ├── redeployEscrow.js        deploy เฉพาะ FreightEscrowV2 โดยใช้ CGX เดิม
│   ├── deployCGX.js             deploy เฉพาะ CargoX (CGX)
│   ├── smokeTestV2.js           ทดสอบ flow จริงบน Sepolia
│   └── deploy.js                deploy รุ่นเก่า V1 (FreightEscrow)
├── test/               Unit tests (Hardhat) — รวม V3, invariant/ และ v2-findings/ (จำลองข้อบกพร่องของ V2)
├── reports/            ผล Slither/Aderyn, coverage, gas, latency, cost model
├── oracle/             Oracle service อ่านสถานะเที่ยวบิน → trigger ปล่อยเงิน
│   ├── awbOracle.js
│   └── mock-api/                Mock API จำลองสถานะสายการบิน
├── frontend/           เว็บ Next.js 14 (ตัวที่ deploy บน Vercel)
│   └── src/
│       ├── app/                 หน้าเว็บ
│       ├── components/          UI components
│       └── lib/contract.js      ABI + ที่อยู่ contract
├── hardhat.config.js   ตั้งค่าเครือข่าย (localhost, sepolia)
└── preview.html        ตัวอย่างหน้าเว็บแบบ static
```

---

## สิ่งที่ต้องมี (Prerequisites)

- Node.js 18+ และ npm
- MetaMask (สำหรับใช้งานหน้าเว็บ)
- Sepolia RPC URL — รับฟรีจาก [Alchemy](https://alchemy.com) หรือ [Infura](https://infura.io)
- Sepolia ETH สำหรับทดสอบ — รับฟรีจาก faucet

---

## ติดตั้ง (Setup)

```bash
# 1. ติดตั้ง dependencies (มี 3 ส่วนแยกกัน)
npm install                    # root — Hardhat / smart contracts
cd frontend && npm install     # เว็บ
cd ../oracle && npm install    # oracle (ถ้าจะรัน)
cd ..

# 2. สร้างไฟล์ความลับจาก template
cp .env.example .env                              # ค่าสำหรับ deploy contract + oracle
cp frontend/.env.local.example frontend/.env.local # ค่าสำหรับเว็บ
```

### ตั้งค่า `.env` (root)
ใช้ตอน deploy contract และรัน oracle — **ห้าม commit ไฟล์นี้** (ถูก `.gitignore` ไว้แล้ว)

```ini
SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_API_KEY
PRIVATE_KEY=your_private_key_here          # private key ของ wallet (ไม่ต้องมี 0x)
ETHERSCAN_API_KEY=your_etherscan_api_key   # สำหรับ verify contract (ไม่บังคับ)
CONTRACT_ADDRESS=0x...                     # เติมหลัง deploy เสร็จ (สำหรับ oracle)
ORACLE_PRIVATE_KEY=your_oracle_private_key # จะใช้ตัวเดียวกับ PRIVATE_KEY ก็ได้
```

### ตั้งค่า `frontend/.env.local`
```ini
# Public (ไป browser ได้)
NEXT_PUBLIC_CONTRACT_ADDRESS=0x...   # FreightEscrowV2 (ได้จาก npm run deploy:v2)
NEXT_PUBLIC_TOKEN_ADDRESS=0x...      # CargoX (CGX)
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_CHAIN_NAME=Sepolia
NEXT_PUBLIC_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY

# Server-side only (ใช้โดย /api/oracle/confirm-rcf และ /api/faucet — ห้ามมี prefix NEXT_PUBLIC)
SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
ORACLE_PRIVATE_KEY=key_ของ_wallet_ที่_deploy_contract   # ต้องมี Sepolia ETH
```

---

## คำสั่งที่ใช้บ่อย

### Smart Contracts (จาก root)
```bash
npx hardhat compile           # คอมไพล์ contract → สร้าง artifacts/
npm test                      # รัน unit tests
npm run deploy:v2             # ★ deploy CargoX + FreightEscrowV2 ขึ้น Sepolia
npm run deploy:v2:local       # deploy ชุดเดียวกันขึ้น hardhat node ในเครื่อง
npm run test:gas              # รันเทสต์พร้อมรายงาน gas
npm run test:v3               # เทสต์ V3 + invariant (conservation)
npm run test:findings         # เทสต์ที่จำลองข้อบกพร่องของ V2
npm run deploy:v3             # deploy mUSDC + FreightEscrowV3 ขึ้น Sepolia (ตั้ง ORACLES / REQUIRED_CONFIRMATIONS ใน .env ก่อน)
npm run node                  # รัน local blockchain (hardhat node)
```
หลัง `deploy:v2` สคริปต์จะ print ที่อยู่ทั้ง 2 contract — เอาไปใส่ `CONTRACT_ADDRESS` ใน `.env` และ `NEXT_PUBLIC_CONTRACT_ADDRESS` + `NEXT_PUBLIC_TOKEN_ADDRESS` ในเว็บ (`deploy:sepolia` / `deploy:local` เดิมเป็นของ V1 รุ่นเก่า)

คำสั่งวัดผลของ V3 (`gas:lifecycle`, `latency:sim`, `latency:sepolia`, `cost-model`) ดูใน [SUPPLEMENTARY.md](SUPPLEMENTARY.md)

### เว็บ (จาก `frontend/`)
```bash
npm run dev                   # dev server → http://localhost:3000
npm run build                 # build สำหรับ production
npm start                     # รัน production build
```

### Oracle (จาก `oracle/`)
```bash
npm start                     # รัน oracle service (อ่านสถานะ → ปล่อยเงิน)
```

---

## Deploy เว็บขึ้น Vercel

โปรเจกต์ Vercel ผูกกับ GitHub repo branch `main` — push แล้ว deploy อัตโนมัติ

**ตั้งค่าใน Project Settings ที่จำเป็น:**
| Setting | ค่า |
|---------|-----|
| **Root Directory** | `frontend` |
| Build / Install / Output Command | **ใช้ค่า default ของ Next.js** (ปิด Override — อย่าใส่ `cd frontend`) |
| Env: `NEXT_PUBLIC_CONTRACT_ADDRESS` | `0x3818933C92dd9Bc251D40eF78988C2DCf600CC32` (FreightEscrowV2 ที่ใช้อยู่) |
| Env: `NEXT_PUBLIC_TOKEN_ADDRESS` | `0x05d1E1322f3Fa137bCa9cdc73604b6CD4bc3d44c` (CargoX/CGX) |
| Env: `SEPOLIA_RPC_URL` | RPC จาก Alchemy/Infura (สำหรับ serverless oracle) |
| Env: `ORACLE_PRIVATE_KEY` | key ของ wallet ที่เป็น oracle (deployer) มี Sepolia ETH |

> ⚠️ ถ้าตั้ง Root Directory = `frontend` แล้ว **ห้าม**ใส่ `cd frontend` ในคำสั่ง build/install อีก ไม่งั้น build จะ fail (`cd: frontend: No such file or directory`)

---

## โหมดทดสอบในหน้าเดียว + Privacy (สำหรับ demo)

**1. Oracle Panel แยกหน้า ([/oracle](frontend/src/app/oracle/page.js))**
แผงจำลอง data feed สายการบิน — แสดงรายการที่รอ RCF และให้กดยืนยัน (attest)
- กดแล้วเรียก API route [`/api/oracle/confirm-rcf`](frontend/src/app/api/oracle/confirm-rcf/route.js)
- server (ถือ `ORACLE_PRIVATE_KEY`) เรียก `attestRCF()` — เมื่อครบ **M-of-N** attestations contract ปล่อยเงินอัตโนมัติ
- **ไม่ต้องรัน `oracle/` แยกบนเครื่อง** และผู้กดไม่เสีย gas (oracle wallet จ่ายเอง)
- แยกบทบาท Oracle ออกจาก dApp ของ Forwarder (separation of concerns) — โค้ด poll-API เดิมยังอยู่ใน [oracle/](oracle/)

**2. Wallet identity (ไม่มีรหัสผ่าน)**
ตัวตนผู้ใช้คือ wallet (MetaMask) ตามมาตรฐาน web3 — ไม่มี username/password gate หน้ารายการ default แสดงเฉพาะ **"ของฉัน"** (รายการที่ wallet เป็นคู่ค้า) · คนนอกเห็นแค่ยอดรวมในการ์ด "ภาพรวม Vault" · เฉพาะ owner ของ contract ที่มีปุ่ม "ทั้งหมด (owner)"

**3. ชำระด้วย stablecoin CGX (ERC-20)**
สร้างรายการต้อง `approve` แล้วล็อก CGX (กดปุ่ม "ขอ CGX ฟรี" รับจาก faucet) ผู้รับเงินกด **Withdraw** เพื่อถอน (pull-over-push) ฝั่ง B ตรวจ AWB hash จากเอกสารจริงได้ก่อนยืนยัน

> ⚠️ **ข้อจำกัดเรื่อง Privacy:** ข้อมูลบน public blockchain เปิดเผยตามธรรมชาติ — ใครก็ query ผ่าน [Etherscan](https://sepolia.etherscan.io) ได้ มาตรการข้างต้นคือความเป็นส่วนตัว **ระดับ UI** เท่านั้น ไม่ใช่การเข้ารหัส on-chain (เอกสาร AWB เก็บเป็น keccak256 hash อยู่แล้ว — ตัวเอกสารจริงไม่ขึ้น chain) การปกปิดข้อมูลจริงต้องใช้ encryption off-chain / zk-proof / private chain

## ไฟล์ที่ห้าม commit (อยู่ใน `.gitignore` แล้ว)

```
.env                  node_modules/        artifacts/
frontend/.env.local   frontend/.next/      cache/
```
ตอนย้ายเครื่อง: clone git แล้ว `npm install` ใหม่ — ส่วนไฟล์ `.env*` ต้องก๊อปด้วยมือเอง (มี private key อย่า push ขึ้น GitHub)

---

## เครือข่าย

- **Blockchain:** Ethereum Sepolia Testnet (chainId `11155111`)
- **FreightEscrowV2** (verified ✓, no-arbiter): [`0x3818933C92dd9Bc251D40eF78988C2DCf600CC32`](https://sepolia.etherscan.io/address/0x3818933C92dd9Bc251D40eF78988C2DCf600CC32#code)
- **CargoX (CGX) token** (verified ✓): [`0x05d1E1322f3Fa137bCa9cdc73604b6CD4bc3d44c`](https://sepolia.etherscan.io/address/0x05d1E1322f3Fa137bCa9cdc73604b6CD4bc3d44c#code)
- **FreightEscrowV3** (M = 2 of N = 3; web app still uses V2): [`0x8f8Bb7E99F98cCC378558E6E485E5906935b5841`](https://sepolia.etherscan.io/address/0x8f8Bb7E99F98cCC378558E6E485E5906935b5841#code)
- **mUSDC token** (6 decimals, used by V3): [`0x7a1c596C749DAFBF072B39c4af581649D4B62286`](https://sepolia.etherscan.io/address/0x7a1c596C749DAFBF072B39c4af581649D4B62286#code)
- **Platform Fee:** 0.5% · **Oracle threshold:** M-of-N (live demo M=1; M≥2 tested and settable via `setRequiredConfirmations`)
- **Settlement is fully automated** — release on oracle RCF; the only fallback is an automatic timeout refund. No human arbiter / dispute resolution (removed to eliminate the centralized trust point).
- **Superseded deployments:** escrow `0x030c…EA6C`→`0x3818…CC32` (no-dispute); V1 ETH-based `0x58Ed…671f06`

📄 Research paper ไม่ได้รวมอยู่ใน repo นี้ (เก็บแยก) · ทีมที่พัฒนาต่อ: อ่าน [HANDOFF.md](HANDOFF.md)
