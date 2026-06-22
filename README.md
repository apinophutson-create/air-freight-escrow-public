# Air Freight Escrow

ระบบ Escrow และปล่อยเงินอัตโนมัติสำหรับการขนส่งสินค้าทางอากาศ บนบล็อกเชน Ethereum (Sepolia Testnet)

Forwarder B (ผู้ซื้อ) ล็อก stablecoin (CGX) เข้า Smart Contract → Forwarder A (ผู้ขาย) ส่งสินค้าและออก AWB → เมื่อสายการบินบันทึกสถานะ **RCF** (สินค้าถูกขนออกจากเครื่องที่ปลายทาง) Oracle แบบ M-of-N ยืนยันแล้ว Smart Contract ปล่อยเงินให้ Forwarder A อัตโนมัติ — ไม่ต้องมีตัวกลาง

🔗 **Production:** https://air-freight-escrow.vercel.app/

---

## โครงสร้างโปรเจกต์

```
.
├── contracts/          Smart contracts (Solidity 0.8.28)
│   ├── FreightEscrow.sol        สัญญาหลัก (escrow + ปล่อยเงิน)
│   ├── EscrowVault.sol
│   ├── FreightEscrowToken.sol
│   └── MockUSDC.sol
├── scripts/            สคริปต์ deploy contract
│   ├── deploy.js                deploy FreightEscrow
│   └── deployCGX.js
├── test/               Unit tests (Hardhat)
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
NEXT_PUBLIC_CONTRACT_ADDRESS=0x58Ed8b8EEd6E27525999845a1564DF8190671f06
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_CHAIN_NAME=Sepolia
NEXT_PUBLIC_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY

# Server-side only (สำหรับ serverless oracle + passphrase gate)
SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
ORACLE_PRIVATE_KEY=key_ของ_wallet_ที่_deploy_contract   # ต้องมี Sepolia ETH
APP_PASSPHRASE=รหัสผ่านเข้าหน้าเว็บ                       # เว้นว่าง = ปิด gate
```

---

## คำสั่งที่ใช้บ่อย

### Smart Contracts (จาก root)
```bash
npx hardhat compile           # คอมไพล์ contract → สร้าง artifacts/
npm test                      # รัน unit tests
npm run deploy:sepolia        # deploy FreightEscrow ขึ้น Sepolia
npm run deploy:local          # deploy ขึ้น hardhat node ในเครื่อง
npm run node                  # รัน local blockchain (hardhat node)
```
หลัง `deploy:sepolia` สคริปต์จะ print ที่อยู่ contract — เอาไปใส่ `CONTRACT_ADDRESS` ใน `.env` และ `NEXT_PUBLIC_CONTRACT_ADDRESS` ในเว็บ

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
| Env: `NEXT_PUBLIC_CONTRACT_ADDRESS` | `0x030c8953461Af77ABc2Cb8D8B1a246B5835fEA6C` (FreightEscrowV2) |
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
ตัวตนผู้ใช้คือ wallet (MetaMask) ตามมาตรฐาน web3 — ไม่มี username/password gate หน้ารายการ default แสดงเฉพาะ **"ของฉัน"** (รายการที่ wallet เป็นคู่ค้า) มีปุ่ม "ทั้งหมด" สำหรับดูรายการสาธารณะ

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
- **Platform Fee:** 0.5% · **Oracle threshold:** M-of-N (live demo M=1; M≥2 tested and settable via `setRequiredConfirmations`)
- **Settlement is fully automated** — release on oracle RCF; the only fallback is an automatic timeout refund. No human arbiter / dispute resolution (removed to eliminate the centralized trust point).
- **Superseded deployments:** escrow `0x030c…CC32`→`0x3818…` (no-dispute); V1 ETH-based `0x58Ed…671f06`

Research paper (IEEE two-column Word, figures embedded): [paper/Air-Freight-Escrow-Paper-IEEE.docx](paper/Air-Freight-Escrow-Paper-IEEE.docx) · Thai edition [paper/Air-Freight-Escrow-Paper-IEEE-TH.docx](paper/Air-Freight-Escrow-Paper-IEEE-TH.docx) (source [paper/Air-Freight-Escrow-Paper-TH.md](paper/Air-Freight-Escrow-Paper-TH.md), built via [paper/md2docx_ieee_th.py](paper/md2docx_ieee_th.py)) · editable English source [paper/Air-Freight-Escrow-Paper.md](paper/Air-Freight-Escrow-Paper.md) · figures regenerated by [paper/make_figures.py](paper/make_figures.py) into [paper/figures/](paper/figures/) · `.docx` rebuilt via [paper/md2docx_ieee.py](paper/md2docx_ieee.py) · analysis artifacts incl. the [citation audit](paper/reports/citation-audit.md) in [paper/reports/](paper/reports/).
