"use client";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Radio, Plane, Loader2, CheckCircle2, ArrowLeft, RefreshCw } from "lucide-react";
import { getContract } from "../../lib/contract";

const IATA_LEGEND = [
  { code: "BKD", th: "จองพื้นที่ขนส่งแล้ว", en: "Booked" },
  { code: "RCS", th: "สายการบินรับสินค้าแล้ว", en: "Received from Shipper" },
  { code: "MAN", th: "บรรจุในเที่ยวบินแล้ว", en: "Manifested" },
  { code: "DEP", th: "เครื่องบินออกเดินทาง", en: "Departed" },
  { code: "ARR", th: "เครื่องบินถึงปลายทาง", en: "Arrived" },
  { code: "RCF", th: "ปลายทางรับสินค้าแล้ว ← จุดปล่อยเงิน", en: "Received from Flight" },
  { code: "DLV", th: "ส่งมอบสินค้าเรียบร้อย", en: "Delivered" },
];
const IATA_FLOW = IATA_LEGEND.map((x) => x.code);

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
        <div className="card p-4 space-y-3">
          <div>
            <p className="font-semibold text-slate-700 mb-1">แผงควบคุม Oracle — ตัวกลางส่งข้อมูลจากโลกจริงเข้า Blockchain</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Oracle ทำหน้าที่ตรวจสอบสถานะการขนส่งสินค้าทางอากาศจากระบบสายการบิน แล้วส่งให้ Smart Contract รับรู้
              เมื่อสินค้าถึงปลายทาง (สถานะ <strong>RCF</strong>) และมี Oracle ยืนยันครบเกณฑ์ <em>M-of-N</em> →
              Smart Contract ปล่อยเงินให้ผู้ขายอัตโนมัติ ไม่ต้องมีคนกลางอนุมัติ
            </p>
          </div>
          <p className="text-xs bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-amber-800">
            🧪 หน้านี้เป็น <strong>ระบบจำลอง (Demo)</strong> — แทนการเชื่อมสายการบินจริง ผู้ใช้กดปุ่ม “ยืนยัน RCF” เองเพื่อทดสอบการทำงาน
          </p>

          <details className="text-xs">
            <summary className="cursor-pointer text-sky-600 font-medium select-none">
              📖 อธิบายเพิ่มเติม — สถานะ IATA, M-of-N, ลายเซ็นดิจิทัล
            </summary>
            <div className="mt-3 space-y-3 text-slate-600">
              <div>
                <p className="font-semibold text-slate-700 mb-1">สถานะการขนส่งของสายการบิน (IATA) เรียงตามลำดับ</p>
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <table className="w-full text-[11px]">
                    <tbody>
                      {IATA_LEGEND.map((x) => (
                        <tr key={x.code} className={`border-b border-slate-100 ${x.code === "RCF" ? "bg-green-50" : ""}`}>
                          <td className="px-2 py-1 font-mono font-bold text-slate-700 w-12">{x.code}</td>
                          <td className="px-2 py-1">{x.th}</td>
                          <td className="px-2 py-1 text-slate-400">{x.en}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1 text-slate-500">ระบบจริง: Oracle เชื่อม IATA <strong>ONE Record API</strong> เมื่อสถานะไล่ {IATA_FLOW.join("→")} จะดึงมาอัตโนมัติแล้วแจ้ง Smart Contract</p>
              </div>

              <div>
                <p className="font-semibold text-slate-700">M-of-N Attestations คืออะไร</p>
                <p>กลไกยืนยันจากหลายฝ่าย เช่น มี Oracle 5 ตัว (N=5) กำหนดให้ต้องเห็นตรงกันอย่างน้อย 3 ตัว (M=3) จึงถือว่าข้อมูลน่าเชื่อถือ — ลดความเสี่ยงจาก Oracle ตัวเดียวที่อาจผิดพลาดหรือถูกแฮ็ก</p>
              </div>

              <div>
                <p className="font-semibold text-slate-700">“เซ็นด้วย oracle wallet ฝั่ง server” หมายถึง</p>
                <p>Oracle แต่ละตัวมี wallet ของตัวเอง เมื่อส่งข้อมูลว่าสถานะเป็น RCF จะใช้ private key ลงลายเซ็นดิจิทัล เพื่อพิสูจน์ว่าข้อมูล (1) มาจาก Oracle ตัวจริง และ (2) ไม่ถูกแก้ไขระหว่างทาง Smart Contract จึงเชื่อถือได้</p>
              </div>

              <p className="bg-slate-50 border border-slate-200 rounded px-3 py-2">
                เปรียบเทียบง่ายๆ เหมือน <strong>เอสโครว์อัตโนมัติ</strong>: เมื่อระบบตรวจพบว่าสินค้าถึงปลายทางจริง และมีพยานดิจิทัลยืนยันครบเกณฑ์ เงินจะถูกโอนทันทีโดยไม่ต้องมีคนกลางมานั่งอนุมัติ
              </p>
            </div>
          </details>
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
