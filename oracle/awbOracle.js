/**
 * AWB Oracle Script — Air Freight Escrow
 *
 * Poll Mock Airline API ทุก 30 วินาที
 * เมื่อ AWB ถึงสถานะ RCF → เรียก confirmRCF() บน Smart Contract
 *
 * Usage:
 *   1. node mock-api/server.js     (เปิด Mock API ก่อน)
 *   2. node awbOracle.js           (เปิด Oracle)
 */

require("dotenv").config({ path: "../.env" });
const { ethers } = require("ethers");

// ── Config ─────────────────────────────────────────────────────────────────────
const RPC_URL        = process.env.SEPOLIA_RPC_URL   || "http://127.0.0.1:8545";
const PRIVATE_KEY    = process.env.ORACLE_PRIVATE_KEY || process.env.PRIVATE_KEY;
const CONTRACT_ADR   = process.env.CONTRACT_ADDRESS;
const MOCK_API_URL   = process.env.MOCK_API_URL      || "http://localhost:4000";
const POLL_INTERVAL  = 30_000;

if (!CONTRACT_ADR) { console.error("ERROR: Set CONTRACT_ADDRESS in .env"); process.exit(1); }
if (!PRIVATE_KEY)  { console.error("ERROR: Set PRIVATE_KEY in .env");      process.exit(1); }

const ABI = [
  "function getAllShipments() view returns (string[])",
  "function getShipment(string awbNumber) view returns (tuple(string awbNumber, address forwarderA, address forwarderB, uint256 amount, uint256 platformFee, bytes32 awbDocHash, uint8 status, uint256 createdAt, uint256 awbSubmittedAt, string flightNumber, string origin, string destination, string cargoDescription, bool forwarderARaiseDispute, bool forwarderBRaiseDispute))",
  "function confirmRCF(string awbNumber)",
  "event PaymentReleased(string indexed awbNumber, address indexed forwarderA, uint256 amount)",
];

const CONTRACT_STATUS = { PENDING: 0, AWB_SUBMITTED: 1, COMPLETED: 3, REFUNDED: 4, DISPUTED: 5 };

// ── Fetch AWB status from Mock API ─────────────────────────────────────────────
async function getAWBStatus(awbNumber) {
  try {
    const res  = await fetch(`${MOCK_API_URL}/track/${awbNumber}`);
    const json = await res.json();

    if (!json.success) return null;

    return {
      statusCode:    json.data.currentStatus.code,
      descriptionTh: json.data.currentStatus.descriptionTh,
      isReleased:    json.data.currentStatus.isReleased,
      phase:         json.data.currentStatus.phase,
    };
  } catch {
    console.error(`  [API ERROR] ไม่สามารถติดต่อ Mock API ได้ — รัน mock-api/server.js ก่อนหรือยัง?`);
    return null;
  }
}

// ── Main ───────────────────────────────────────────────────────────────────────
async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet   = new ethers.Wallet(PRIVATE_KEY, provider);
  const contract = new ethers.Contract(CONTRACT_ADR, ABI, wallet);

  console.log("╔════════════════════════════════════════════╗");
  console.log("║   Air Freight Escrow — Oracle              ║");
  console.log("╠════════════════════════════════════════════╣");
  console.log(`║  Contract : ${CONTRACT_ADR.slice(0, 20)}...  ║`);
  console.log(`║  Oracle   : ${wallet.address.slice(0, 20)}...  ║`);
  console.log(`║  API      : ${MOCK_API_URL}            ║`);
  console.log(`║  Poll     : ทุก ${POLL_INTERVAL / 1000} วินาที                ║`);
  console.log("╚════════════════════════════════════════════╝\n");

  contract.on("PaymentReleased", (awbNumber, forwarderA, amount) => {
    console.log(`\n💰 เงินถูกปล่อยแล้ว!`);
    console.log(`   AWB      : ${awbNumber}`);
    console.log(`   ผู้รับ    : ${forwarderA}`);
    console.log(`   จำนวน    : ${ethers.formatEther(amount)} ETH\n`);
  });

  async function pollOnce() {
    console.log(`\n[${new Date().toLocaleTimeString("th-TH")}] กำลังตรวจสอบ...`);

    let awbNumbers;
    try {
      awbNumbers = await contract.getAllShipments();
    } catch {
      console.error("  ไม่สามารถเชื่อมต่อ Blockchain ได้");
      return;
    }

    if (awbNumbers.length === 0) {
      console.log("  ยังไม่มีรายการขนส่ง");
      return;
    }

    for (const awb of awbNumbers) {
      const shipment     = await contract.getShipment(awb);
      const contractStatus = Number(shipment.status);

      // ข้าม shipment ที่จบแล้วหรืออยู่ระหว่างพิพาท
      if (
        contractStatus === CONTRACT_STATUS.COMPLETED ||
        contractStatus === CONTRACT_STATUS.REFUNDED  ||
        contractStatus === CONTRACT_STATUS.DISPUTED
      ) continue;

      // ดึงสถานะจาก Mock API
      const apiStatus = await getAWBStatus(awb);

      if (!apiStatus) {
        console.log(`  ${awb} → ไม่พบใน Mock API (ยังไม่ได้ลงทะเบียน)`);
        continue;
      }

      const arrow = "─".repeat(Math.min(apiStatus.phase, 6));
      console.log(`  ${awb} → [${apiStatus.statusCode}] ${apiStatus.descriptionTh}`);
      console.log(`          BKD${arrow}${apiStatus.statusCode} (${apiStatus.phase}/6)`);

      // ถ้าถึง RCF แล้ว → ปล่อยเงิน
      if (apiStatus.isReleased) {
        console.log(`  ✈ RCF ตรวจพบ! กำลังเรียก confirmRCF บน Blockchain...`);
        try {
          const tx = await contract.confirmRCF(awb);
          console.log(`  📤 Tx ส่งแล้ว: ${tx.hash}`);
          await tx.wait();
          console.log(`  ✅ ยืนยันบน Chain แล้ว — เงินโอนให้ Forwarder A ทันที`);
        } catch (err) {
          if (err.message?.includes("Invalid status")) {
            console.log(`  (ดำเนินการแล้ว)`);
          } else {
            console.error(`  ERROR: ${err.reason || err.message}`);
          }
        }
      }
    }
  }

  await pollOnce();
  setInterval(pollOnce, POLL_INTERVAL);
}

main();
