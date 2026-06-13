"use client";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Radio, Plane, Loader2, CheckCircle2, ArrowLeft, RefreshCw } from "lucide-react";
import { getContract } from "../../lib/contract";

const IATA_FLOW = ["BKD", "RCS", "MAN", "DEP", "ARR", "RCF", "DLV"];

export default function OraclePanel() {
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");        // awb being attested
  const [msg, setMsg] = useState(null);        // {type, text}

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const c = await getContract(false);
      const awbs = await c.getAllShipments();
      const required = Number(await c.requiredConfirmations());
      const rows = await Promise.all(awbs.map(async (awb) => {
        const s = await c.getShipment(awb);
        return {
          awb, flight: s.flightNumber, origin: s.origin, dest: s.destination,
          status: Number(s.status), confirmations: Number(s.confirmations), required,
        };
      }));
      // Only shipments awaiting RCF (PENDING / AWB_SUBMITTED)
      setShipments(rows.filter((r) => r.status === 0 || r.status === 1).reverse());
    } catch (e) {
      setMsg({ type: "err", text: e.reason || e.message || "โหลดข้อมูลไม่ได้ — เชื่อม MetaMask หรือยัง?" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function attest(awb) {
    setMsg(null); setBusy(awb);
    try {
      const res = await fetch("/api/oracle/confirm-rcf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ awbNumber: awb }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "attest ไม่สำเร็จ");
      setMsg({
        type: "ok",
        text: data.released
          ? `RCF ครบ ${data.confirmations}/${data.required} — ปล่อยเงินแล้ว ✓`
          : `บันทึก attestation ${data.confirmations}/${data.required} แล้ว (รอครบ threshold)`,
      });
      await load();
    } catch (e) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-sky-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10 shadow-sm">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-sky-600 text-white p-2 rounded-xl"><Radio size={20} /></div>
            <div>
              <h1 className="text-base font-bold text-slate-800 leading-none">Airline RCF Oracle</h1>
              <p className="text-xs text-slate-500">Independent cargo-status attestation · IATA RCF</p>
            </div>
          </div>
          <Link href="/" className="btn-secondary text-sm"><ArrowLeft size={14} /> กลับหน้าหลัก</Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-5">
        <div className="card p-4 text-sm text-slate-600">
          <p className="font-semibold text-slate-700 mb-1">แผงควบคุม Oracle (จำลอง data feed สายการบิน)</p>
          <p className="text-xs leading-relaxed">
            ในระบบจริง Oracle จะอ่านสถานะจาก IATA ONE Record API ({IATA_FLOW.join("→")}) อัตโนมัติ
            หน้านี้จำลองให้กดยืนยันสถานะ <strong>RCF</strong> เอง — เมื่อครบ <em>M-of-N</em> attestations
            Smart Contract จะปล่อยเงินทันที (เซ็นด้วย oracle wallet ฝั่ง server)
          </p>
        </div>

        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-slate-600">รายการที่รอ RCF ({shipments.length})</p>
          <button onClick={load} className="btn-secondary" disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> รีเฟรช
          </button>
        </div>

        {msg && (
          <div className={`p-3 rounded-lg text-sm border ${
            msg.type === "ok" ? "bg-green-50 border-green-200 text-green-800" : "bg-red-50 border-red-200 text-red-700"}`}>
            {msg.text}
          </div>
        )}

        {shipments.length === 0 ? (
          <div className="text-center py-12 text-slate-400 text-sm">ไม่มีรายการที่รอยืนยัน RCF</div>
        ) : (
          <div className="space-y-3">
            {shipments.map((r) => (
              <div key={r.awb} className="card p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800">{r.awb}</p>
                  <p className="text-xs text-slate-500">{r.flight} · {r.origin} → {r.dest}</p>
                  <p className="text-xs text-sky-600 mt-1">
                    Attestations: {r.confirmations}/{r.required}
                    {r.status === 0 && <span className="text-slate-400"> · ยังไม่ส่ง AWB</span>}
                  </p>
                </div>
                <button className="btn-primary shrink-0" onClick={() => attest(r.awb)} disabled={busy === r.awb}>
                  {busy === r.awb ? <Loader2 size={14} className="animate-spin" /> : <Plane size={14} />}
                  ยืนยัน RCF
                </button>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
