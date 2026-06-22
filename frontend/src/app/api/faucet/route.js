import { ethers } from "ethers";

// ต้องรันบน Node.js runtime (ใช้ ethers + เซ็น tx ฝั่ง server)
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── Server-side config (ไม่มี prefix NEXT_PUBLIC = ไม่หลุดไป browser) ──────────────
// ORACLE_PRIVATE_KEY = wallet ของ deployer ซึ่งเป็น owner ของ token CGX ด้วย
// (escrow owner = token owner = oracle = 0x938173Fbb19119A51ee5102f5F3a61C9CED4E8E6)
const RPC_URL    = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const OWNER_KEY  = process.env.ORACLE_PRIVATE_KEY;
const TOKEN_ADDR = process.env.NEXT_PUBLIC_TOKEN_ADDRESS;

const FAUCET_AMOUNT = 10_000n * 10n ** 18n; // 10,000 CGX (18 decimals)

// Minimal ABI — owner-only mint (ไม่มี cooldown)
const ABI = [
  "function mint(address to, uint256 amount)",
  "function balanceOf(address) view returns (uint256)",
];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * POST /api/faucet  { to }
 *
 * แจกเหรียญทดสอบ CGX แบบ "ขอเมื่อไหร่ก็ได้ ไม่จำกัด":
 * server (ถือ key ของ owner) เรียก mint(to, 10000 CGX) บน token contract
 * — owner mint ไม่มี cooldown (ต่างจาก faucet() on-chain ที่จำกัด 24 ชม.)
 * และผู้ขอไม่ต้องเสีย gas (owner wallet เป็นผู้จ่าย)
 */
export async function POST(req) {
  try {
    if (!OWNER_KEY) {
      return json({ ok: false, error: "ยังไม่ได้ตั้งค่า ORACLE_PRIVATE_KEY บนเซิร์ฟเวอร์" }, 500);
    }
    if (!TOKEN_ADDR) {
      return json({ ok: false, error: "ยังไม่ได้ตั้งค่า NEXT_PUBLIC_TOKEN_ADDRESS" }, 500);
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ ok: false, error: "Invalid JSON body" }, 400);
    }

    const to = body?.to?.toString().trim();
    if (!to || !ethers.isAddress(to)) {
      return json({ ok: false, error: "ต้องระบุ address ผู้รับที่ถูกต้อง" }, 400);
    }

    const provider = new ethers.JsonRpcProvider(RPC_URL);
    const wallet   = new ethers.Wallet(OWNER_KEY, provider);
    const token    = new ethers.Contract(TOKEN_ADDR, ABI, wallet);

    const tx = await token.mint(to, FAUCET_AMOUNT);
    const receipt = await tx.wait();

    let balance = null;
    try { balance = (await token.balanceOf(to)).toString(); } catch {}

    return json({
      ok: true,
      txHash: tx.hash,
      blockNumber: receipt?.blockNumber ?? null,
      to,
      amount: FAUCET_AMOUNT.toString(),
      balance,
    });
  } catch (err) {
    const reason = err?.reason || err?.shortMessage || err?.message || "Faucet failed";
    // server wallet ไม่ใช่ owner ของ token
    if (/Ownable|unauthorized|owner/i.test(reason)) {
      return json({ ok: false, error: "server wallet ไม่ใช่เจ้าของ (owner) ของ token CGX — ORACLE_PRIVATE_KEY ต้องเป็น owner (0x9381…E8E6)" }, 403);
    }
    if (/insufficient funds/i.test(reason)) {
      return json({ ok: false, error: "server wallet มี Sepolia ETH ไม่พอจ่าย gas — เติมจาก faucet" }, 402);
    }
    return json({ ok: false, error: reason }, 500);
  }
}
