import { ethers } from "ethers";

// ต้องรันบน Node.js runtime (ใช้ ethers + เซ็น tx ฝั่ง server)
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── Server-side config (ไม่มี prefix NEXT_PUBLIC = ไม่หลุดไป browser) ──────────────
const RPC_URL         = process.env.SEPOLIA_RPC_URL || "https://rpc.sepolia.org";
const ORACLE_KEY      = process.env.ORACLE_PRIVATE_KEY;
const CONTRACT_ADDR   = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS;

// Minimal ABI — FreightEscrowV2 oracle attestation
const ABI = [
  "function attestRCF(string awbNumber)",
  "function getShipment(string awbNumber) view returns (tuple(string awbNumber, address forwarderA, address forwarderB, uint256 amount, uint256 platformFee, bytes32 awbDocHash, uint8 status, uint256 createdAt, uint256 awbSubmittedAt, uint256 confirmations, string flightNumber, string origin, string destination, string cargoDescription, bool forwarderARaiseDispute, bool forwarderBRaiseDispute))",
  "function getAttestation(string awbNumber) view returns (uint256 confirmations, uint256 required)",
];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * POST /api/oracle/confirm-rcf  { awbNumber }
 *
 * จำลองบทบาท Oracle: เมื่อสายการบินยืนยันสถานะ RCF (สินค้าถึงปลายทาง)
 * server (ถือ key ของ oracle wallet) เรียก attestRCF() บน Smart Contract
 * → เมื่อครบ M-of-N attestations contract ปล่อยเงินให้ Forwarder A อัตโนมัติ
 *
 * ผู้กดปุ่มบนหน้าเว็บไม่ต้องเสีย gas — oracle wallet เป็นผู้จ่าย
 */
export async function POST(req) {
  try {
    if (!ORACLE_KEY) {
      return json({ ok: false, error: "ยังไม่ได้ตั้งค่า ORACLE_PRIVATE_KEY บนเซิร์ฟเวอร์" }, 500);
    }
    if (!CONTRACT_ADDR) {
      return json({ ok: false, error: "ยังไม่ได้ตั้งค่า NEXT_PUBLIC_CONTRACT_ADDRESS" }, 500);
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ ok: false, error: "Invalid JSON body" }, 400);
    }

    const awbNumber = body?.awbNumber?.toString().trim();
    if (!awbNumber) {
      return json({ ok: false, error: "ต้องระบุ awbNumber" }, 400);
    }

    const provider = new ethers.JsonRpcProvider(RPC_URL);
    const wallet   = new ethers.Wallet(ORACLE_KEY, provider);
    const contract = new ethers.Contract(CONTRACT_ADDR, ABI, wallet);

    // ตรวจสถานะก่อน เพื่อคืน error ที่อ่านง่าย (0=PENDING, 1=AWB_SUBMITTED ปล่อยได้)
    let shipment;
    try {
      shipment = await contract.getShipment(awbNumber);
    } catch {
      return json({ ok: false, error: "เชื่อมต่อ Blockchain ไม่ได้ — ตรวจ SEPOLIA_RPC_URL" }, 502);
    }

    if (shipment.forwarderB === ethers.ZeroAddress) {
      return json({ ok: false, error: `ไม่พบรายการ AWB: ${awbNumber}` }, 404);
    }

    const status = Number(shipment.status);
    if (status === 3) return json({ ok: false, error: "รายการนี้ปล่อยเงินไปแล้ว (Completed)" }, 409);
    if (status === 4) return json({ ok: false, error: "รายการนี้คืนเงินไปแล้ว (Refunded)" }, 409);
    if (status === 5) return json({ ok: false, error: "รายการนี้อยู่ระหว่างพิพาท (Disputed)" }, 409);

    // เรียก attestRCF — เมื่อครบ M-of-N attestations contract จะปล่อยเงินอัตโนมัติ
    const tx = await contract.attestRCF(awbNumber);
    const receipt = await tx.wait();

    let confirmations = null, required = null;
    try {
      const att = await contract.getAttestation(awbNumber);
      confirmations = Number(att.confirmations);
      required = Number(att.required);
    } catch {}

    return json({
      ok: true,
      txHash: tx.hash,
      blockNumber: receipt?.blockNumber ?? null,
      awbNumber,
      confirmations,
      required,
      released: confirmations !== null && required !== null && confirmations >= required,
    });
  } catch (err) {
    const reason = err?.reason || err?.shortMessage || err?.message || "Transaction failed";
    // กรณี oracle wallet ไม่ได้รับอนุญาต
    if (/Not authorized oracle/i.test(reason)) {
      return json({ ok: false, error: "Oracle wallet ไม่ได้รับอนุญาต — wallet นี้ต้องเป็นผู้ deploy หรือถูก setOracle ไว้" }, 403);
    }
    if (/insufficient funds/i.test(reason)) {
      return json({ ok: false, error: "Oracle wallet มี Sepolia ETH ไม่พอจ่าย gas — เติมจาก faucet" }, 402);
    }
    return json({ ok: false, error: reason }, 500);
  }
}
