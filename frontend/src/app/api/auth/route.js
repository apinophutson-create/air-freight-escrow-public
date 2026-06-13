export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/**
 * POST /api/auth  { passphrase }
 *
 * ตรวจรหัสผ่านฝั่ง server (เทียบกับ env APP_PASSPHRASE — ไม่อยู่ใน JS bundle)
 * ถ้าถูก: set httpOnly cookie กันคนสุ่มเข้าลิงก์
 *
 * ถ้าไม่ตั้ง APP_PASSPHRASE = ปิด gate (เข้าได้เลย) เพื่อความสะดวกตอน dev
 */
export async function POST(req) {
  const expected = process.env.APP_PASSPHRASE;

  // ไม่ตั้งรหัส = ไม่ล็อก
  if (!expected) return json({ ok: true, gateDisabled: true });

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Invalid request" }, 400);
  }

  const passphrase = body?.passphrase?.toString() ?? "";
  if (passphrase !== expected) {
    return json({ ok: false, error: "รหัสผ่านไม่ถูกต้อง" }, 401);
  }

  // 7 วัน, httpOnly + sameSite + secure
  const cookie = [
    "afe_auth=1",
    "Path=/",
    "Max-Age=604800",
    "HttpOnly",
    "SameSite=Lax",
    "Secure",
  ].join("; ");

  return json({ ok: true }, 200, { "set-cookie": cookie });
}

/**
 * GET /api/auth — เช็คว่า gate เปิดใช้งานอยู่ไหม (ไม่เปิดเผยรหัส)
 */
export async function GET() {
  return json({ gateEnabled: Boolean(process.env.APP_PASSPHRASE) });
}
