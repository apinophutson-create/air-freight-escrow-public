"use client";
import { useState, useEffect } from "react";
import { Lock, Loader2, Plane } from "lucide-react";

const SESSION_KEY = "afe_unlocked";

/**
 * ครอบเนื้อหาทั้งแอปด้วยหน้ากรอกรหัสผ่าน
 * - ตรวจรหัสฝั่ง server ผ่าน /api/auth (รหัสจริงไม่อยู่ใน bundle)
 * - ถ้า server ไม่ได้ตั้ง APP_PASSPHRASE → gate ปิดเอง (เข้าได้เลย)
 */
export default function PassphraseGate({ children }) {
  const [ready, setReady]       = useState(false); // เช็คสถานะ gate เสร็จหรือยัง
  const [unlocked, setUnlocked] = useState(false);
  const [pass, setPass]         = useState("");
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState("");

  useEffect(() => {
    // ปลดแล้วใน session นี้
    if (typeof window !== "undefined" && sessionStorage.getItem(SESSION_KEY) === "1") {
      setUnlocked(true);
      setReady(true);
      return;
    }
    // ถาม server ว่า gate เปิดอยู่ไหม
    fetch("/api/auth")
      .then((r) => r.json())
      .then((d) => {
        if (!d.gateEnabled) setUnlocked(true); // ไม่ได้ตั้งรหัส = เปิดให้เข้า
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res  = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ passphrase: pass }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "เข้าสู่ระบบไม่สำเร็จ");
      sessionStorage.setItem(SESSION_KEY, "1");
      setUnlocked(true);
    } catch (err) {
      setError(err.message || "เข้าสู่ระบบไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }

  // กันจอกระพริบระหว่างเช็คสถานะ
  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-blue-50">
        <Loader2 size={28} className="animate-spin text-blue-500" />
      </div>
    );
  }

  if (unlocked) return children;

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-blue-50 px-4">
      <div className="card w-full max-w-sm p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="bg-blue-600 text-white p-2 rounded-xl">
            <Plane size={20} />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-800 leading-none">Air Freight Escrow</h1>
            <p className="text-xs text-slate-500 mt-0.5">Blockchain Payment System</p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Lock size={14} className="text-slate-400" />
          หน้านี้เป็นส่วนตัว — กรุณากรอกรหัสผ่านเพื่อเข้าใช้งาน
        </div>

        <form onSubmit={submit} className="space-y-3">
          <input
            type="password"
            className="input"
            placeholder="รหัสผ่าน"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            autoFocus
          />
          <button type="submit" className="btn-primary w-full justify-center" disabled={loading || !pass}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
            เข้าสู่ระบบ
          </button>
          {error && (
            <p className="text-sm text-red-600 text-center">{error}</p>
          )}
        </form>
      </div>
    </div>
  );
}
