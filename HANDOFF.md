# HANDOFF — สำหรับทีมที่จะพัฒนาต่อ

**สถานะ:** prototype ใช้งานได้ครบ flow บน Ethereum **Sepolia testnet** — B ล็อก CGX → A ผูก AWB hash → oracle ยืนยัน RCF → ปล่อยเงินอัตโนมัติ → A กดถอน (pull) · ถ้าไม่มี RCF ภายใน 7 วัน B กดคืนเงินเองได้

**เดโม:** https://air-freight-escrow.vercel.app/ · **ติดตั้ง / คำสั่งทั้งหมด:** [README.md](README.md)

## 1. เริ่มต้น (ทำครั้งแรก)

1. **ใช้ key ของทีมเองทั้งหมด** — wallet Sepolia ใหม่ (ขอ Sepolia ETH จาก faucet), RPC จาก Alchemy/Infura, Etherscan API key · repo นี้ไม่มี key ใดๆ
2. **ห้าม commit `.env` และ `frontend/.env.local`** (มี private key) — ทั้งคู่อยู่ใน `.gitignore` แล้ว
3. **Deploy contract ชุดของทีม:** `npm run deploy:v2` → ได้ที่อยู่ CargoX (CGX) + FreightEscrowV2 · wallet ที่ deploy จะเป็นทั้ง owner และ oracle อัตโนมัติ (M = 1)
4. ใส่ที่อยู่ที่ได้ลง `.env` (root) และ `frontend/.env.local` (คัดลอกจาก `frontend/.env.local.example`)
5. **สร้างโปรเจค Vercel ของทีมเอง** (Root Directory = `frontend`, ตั้ง env ตาม README) — เว็บเดิมผูกกับ key ของเจ้าของโปรเจคเดิม

> Contract ชุดเดิมบน Sepolia — FreightEscrowV2 `0x3818933C92dd9Bc251D40eF78988C2DCf600CC32`, CGX `0x05d1E1322f3Fa137bCa9cdc73604b6CD4bc3d44c` — ยังใช้ได้ แต่ owner/oracle เป็น wallet ของเจ้าของเดิม ถ้าจะรับช่วงชุดนี้ ต้องให้เจ้าของเดิมเรียก `transferOwnership` (ทั้ง 2 contract) และ `setOracle` ให้ wallet ของทีม

## 2. ไฟล์ที่ควรรู้

| ส่วน | ไฟล์ |
|---|---|
| สัญญาหลัก | `contracts/FreightEscrowV2.sol` — state machine, oracle M-of-N, timeout 7 วัน, pull-over-push, fee 0.5% |
| Token | `contracts/MockUSDC.sol` → contract `CargoX` (CGX) ERC-20 จำลอง stablecoin (owner mint ได้) |
| เทสต์ | `test/FreightEscrowV2.test.js` (22 tests) |
| เว็บ | `frontend/` (Next.js) · ABI + config: `frontend/src/lib/contract.js` |
| Serverless | `frontend/src/app/api/oracle/confirm-rcf` (เซ็น `attestRCF`) · `frontend/src/app/api/faucet` (mint CGX) — ใช้ `ORACLE_PRIVATE_KEY` |
| Oracle แบบรันเอง | `oracle/awbOracle.js` + `oracle/mock-api/` |
| รุ่นเก่า (อ้างอิงเท่านั้น) | `contracts/FreightEscrow.sol`, `FreightEscrowToken.sol`, `EscrowVault.sol`, `scripts/deploy.js` |

## 3. ข้อจำกัดที่รู้อยู่ (โจทย์สำหรับพัฒนาต่อ)

- **Oracle เป็นแบบจำลอง** — ยังไม่อ่านสถานะ RCF จากสายการบินจริง (เป้าหมาย: IATA ONE Record API) และเดโมตั้ง M = 1 (โค้ดรองรับ M ≥ 2 ผ่าน `setOracle` + `setRequiredConfirmations`)
- **API `/api/oracle/confirm-rcf` ไม่มีการยืนยันตัวตน** (ตั้งใจให้กดทดสอบในเดโม) — ใครก็สั่งปล่อยเงินได้ · ต้องใส่ auth หรือแทนด้วย oracle จริงก่อนใช้กับเงินจริง
- **API `/api/faucet` mint CGX ได้ไม่จำกัด** — ใช้บน testnet เท่านั้น
- **Privacy อยู่ระดับ UI** — ข้อมูล on-chain ใครก็ query ได้ (ทางต่อยอด: zk-proof / private rollup)
- **Forwarder registry / KYC** (`registerForwarder`, `verifyForwarder`, `setRequireVerifiedForwarders`) มีในสัญญาแล้ว แต่ยังไม่ผูกกับ UI
- **ไม่มีระบบ dispute โดยตั้งใจ** — ทางออกเดียวคือ `claimTimeout` เมื่อครบ 7 วัน · กรณีของเสียหาย/ไม่ครบเป็น cargo claim กับสายการบิน/ประกัน ไม่ใช่หน้าที่ของ escrow
- **กฎหมายไทย** — ประกาศ ก.ล.ต. กธ. 5/2565 ห้ามผู้ให้บริการสินทรัพย์ดิจิทัลที่ได้รับอนุญาตสนับสนุนการใช้ digital asset เป็นสื่อชำระเงิน · การใช้งานจริงในไทยควรอยู่ใน sandbox ของ ธปท. หรือ settle มูลค่าจริงเป็นเงินบาท (ควรปรึกษาผู้เชี่ยวชาญ)
