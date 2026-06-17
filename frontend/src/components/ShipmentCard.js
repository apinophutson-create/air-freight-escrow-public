"use client";
import { useState } from "react";
import { ethers } from "ethers";
import {
  FileText, CheckCircle2, XCircle, RotateCcw,
  ChevronDown, ChevronUp, Loader2, ExternalLink, ShieldCheck, Upload, ArrowRight,
} from "lucide-react";
import StatusBadge from "./StatusBadge";
import {
  getContract, formatToken, shortenAddress, formatDate, hashDocument, hashFile, TOKEN_SYMBOL,
} from "../lib/contract";

export default function ShipmentCard({ shipment, currentAccount, isOwner = false, onRefresh }) {
  const [expanded, setExpanded] = useState(false);
  const [awbContent, setAwbContent] = useState("");      // A: document text to submit
  const [awbFile, setAwbFile] = useState(null);          // A: document file to submit
  const [verifyContent, setVerifyContent] = useState(""); // verify by text
  const [verifyFileHash, setVerifyFileHash] = useState(null); // verify by file
  const [verifyFileName, setVerifyFileName] = useState("");
  const [loading, setLoading] = useState(false);
  const [txHash, setTxHash] = useState("");
  const [error, setError] = useState("");

  const s = shipment;
  const isForwarderA = currentAccount?.toLowerCase() === s.forwarderA?.toLowerCase();
  const isForwarderB = currentAccount?.toLowerCase() === s.forwarderB?.toLowerCase();
  const hasDocHash = s.awbDocHash && s.awbDocHash !== ethers.ZeroHash;

  // Verify: file hash takes precedence over text
  const computedHash = verifyFileHash || (verifyContent.trim() ? hashDocument(verifyContent) : null);
  const hashMatches = computedHash && hasDocHash && computedHash.toLowerCase() === s.awbDocHash.toLowerCase();

  async function act(fn) {
    setError(""); setTxHash(""); setLoading(true);
    try {
      const contract = await getContract(true);
      const tx = await fn(contract);
      setTxHash(tx.hash);
      await tx.wait();
      onRefresh?.();
    } catch (err) {
      setError(err.reason || err.message || "Transaction failed");
    } finally {
      setLoading(false);
    }
  }

  async function submitAWB() {
    let docHash;
    if (awbFile) docHash = await hashFile(awbFile);
    else if (awbContent.trim()) docHash = hashDocument(awbContent);
    else { setError("กรุณาอัปโหลดไฟล์ หรือพิมพ์ข้อความ AWB"); return; }
    act((c) => c.submitAWB(s.awbNumber, docHash));
  }

  async function onVerifyFile(file) {
    if (!file) { setVerifyFileHash(null); setVerifyFileName(""); return; }
    setVerifyFileName(file.name);
    setVerifyFileHash(await hashFile(file));
  }
  function confirmByB()  { act((c) => c.confirmByForwarderB(s.awbNumber)); }
  function claimTimeout(){ act((c) => c.claimTimeout(s.awbNumber)); }

  const status = Number(s.status);

  return (
    <div className="card overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between p-4 cursor-pointer hover:bg-slate-50 transition-colors"
        onClick={() => setExpanded(!expanded)}>
        <div className="flex items-center gap-3 min-w-0">
          <div className="text-blue-600 shrink-0">✈</div>
          <div className="min-w-0">
            <p className="font-bold text-slate-800">{s.awbNumber}</p>
            <p className="text-xs text-slate-500">{s.flightNumber} · {s.origin} → {s.destination}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <StatusBadge status={status} />
          <span className="font-mono text-sm font-semibold text-slate-700">
            {formatToken(s.amount)} {TOKEN_SYMBOL}
          </span>
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </div>
      </div>

      {/* Detail */}
      {expanded && (
        <div className="border-t border-slate-100 p-4 space-y-4">
          {/* From (payer B) -> To (payee A) summary */}
          <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
            <div className="text-center min-w-0">
              <p className="text-[11px] text-slate-400 uppercase">ผู้จ่าย · Forwarder B</p>
              <p className="font-mono text-sm text-slate-700 truncate">{shortenAddress(s.forwarderB)}</p>
            </div>
            <div className="flex flex-col items-center text-slate-400 shrink-0 px-1">
              <span className="font-mono text-sm font-bold text-slate-800">{formatToken(s.amount)} {TOKEN_SYMBOL}</span>
              <ArrowRight size={16} className="text-blue-500" />
            </div>
            <div className="text-center min-w-0">
              <p className="text-[11px] text-slate-400 uppercase">ผู้รับ · Forwarder A</p>
              <p className="font-mono text-sm text-slate-700 truncate">{shortenAddress(s.forwarderA)}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
            <InfoRow label="ค่าธรรมเนียม (0.5%)" value={`${formatToken(s.platformFee)} ${TOKEN_SYMBOL}`} />
            <InfoRow label="สินค้า" value={s.cargoDescription} />
            <InfoRow label="เที่ยวบิน" value={s.flightNumber} />
            <InfoRow label="เส้นทาง" value={`${s.origin} → ${s.destination}`} />
            <InfoRow label="สร้างเมื่อ" value={formatDate(s.createdAt)} />
            {s.awbSubmittedAt > 0n && <InfoRow label="ส่ง AWB เมื่อ" value={formatDate(s.awbSubmittedAt)} />}
            {status === 1 && (
              <InfoRow label="RCF attestations" value={`${Number(s.confirmations)} ยืนยันแล้ว`} />
            )}
          </div>

          {/* AWB commitment + public integrity verification (anyone can verify) */}
          {hasDocHash && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <ShieldCheck size={14} className="text-indigo-500" />
                เอกสาร AWB ผูกมัดบน blockchain แล้ว (tamper-evident)
              </div>
              <div className="text-xs text-slate-500 space-y-0.5">
                <p>ผูกมัดโดย: <span className="font-mono">{shortenAddress(s.forwarderA)}</span> · เมื่อ {formatDate(s.awbSubmittedAt)}</p>
                <p className="font-mono break-all">hash: {s.awbDocHash}</p>
              </div>
              <details className="text-xs">
                <summary className="cursor-pointer text-indigo-600 select-none">ตรวจสอบเอกสาร (ใครก็ตรวจได้)</summary>
                <label className="flex items-center gap-2 px-3 py-2 mt-2 border border-dashed border-indigo-300 rounded-lg cursor-pointer hover:bg-indigo-50 text-indigo-700">
                  <Upload size={14} />
                  {verifyFileName || "อัปโหลดไฟล์ AWB ที่ได้รับ เพื่อเทียบ hash"}
                  <input type="file" className="hidden"
                    onChange={(e) => { onVerifyFile(e.target.files?.[0]); setVerifyContent(""); }} />
                </label>
                <p className="text-slate-400 text-center my-1">— หรือ —</p>
                <textarea className="input h-16 resize-none"
                  placeholder="วางข้อความ AWB ที่ได้รับ เพื่อเทียบกับ hash บน chain"
                  value={verifyContent} onChange={(e) => { setVerifyContent(e.target.value); setVerifyFileHash(null); setVerifyFileName(""); }} />
                {computedHash && (
                  hashMatches ? (
                    <p className="text-green-700 flex items-center gap-1 mt-1"><ShieldCheck size={14} /> ตรงกับ hash บน chain ✓ — เอกสารไม่ถูกแก้ไข</p>
                  ) : (
                    <p className="text-red-600 flex items-center gap-1 mt-1"><XCircle size={14} /> ไม่ตรง — เอกสารถูกแก้ไข หรือคนละฉบับ</p>
                  )
                )}
                <p className="text-[11px] text-slate-400 mt-1">
                  หมายเหตุ: การผูกมัดนี้พิสูจน์ <strong>ความครบถ้วน (integrity)</strong> + <strong>ผู้ส่งปฏิเสธไม่ได้</strong> — ไม่ใช่การพิสูจน์ว่าเอกสารเป็นของแท้ การปล่อยเงินใช้สถานะ RCF จาก oracle (สายการบิน) เป็นตัวตัดสิน
                </p>
              </details>
            </div>
          )}

          {/* Actions */}
          <div className="space-y-3 pt-2 border-t border-slate-100">

            {/* Forwarder A: commit AWB document hash (upload file → auto-hash) */}
            {isForwarderA && status === 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-700">ผูกมัดเอกสาร AWB ลง blockchain (commitment กันแก้/กันปฏิเสธทีหลัง)</p>
                <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-blue-300 rounded-lg cursor-pointer hover:bg-blue-50 text-sm text-blue-700">
                  <Upload size={16} />
                  {awbFile ? awbFile.name : "อัปโหลดไฟล์ AWB (PDF/รูป) — ระบบ hash ให้อัตโนมัติ"}
                  <input type="file" className="hidden"
                    onChange={(e) => { setAwbFile(e.target.files?.[0] || null); setAwbContent(""); }} />
                </label>
                <p className="text-xs text-slate-400 text-center">— หรือ —</p>
                <textarea className="input h-16 resize-none"
                  placeholder="พิมพ์/วางข้อความ AWB (สำหรับทดสอบ)"
                  value={awbContent} onChange={(e) => { setAwbContent(e.target.value); setAwbFile(null); }} />
                <p className="text-xs text-slate-400">เก็บเฉพาะ keccak256 hash บน chain — ตัวเอกสารจริงไม่ขึ้น blockchain</p>
                <button className="btn-primary" onClick={submitAWB} disabled={loading}>
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
                  ผูกมัดเอกสาร (Commit AWB hash)
                </button>
              </div>
            )}

            {/* Forwarder B: confirm receipt (verify panel is above, open to anyone) */}
            {isForwarderB && status === 1 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  ตรวจเอกสาร AWB ที่ A ส่งมา (กล่อง “ตรวจสอบเอกสาร” ด้านบน) ให้ตรง hash ก่อน แล้วยืนยันปล่อยเงิน
                </p>
                <button className="btn-success" onClick={confirmByB} disabled={loading}>
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  ยืนยันรับ AWB (ปล่อยเงิน)
                </button>
              </div>
            )}

            {/* Released/refunded note — withdrawal is offered globally in the list banner */}
            {((isForwarderA && status === 3) || (isForwarderB && status === 4)) && (
              <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg p-3">
                {status === 3 ? "เงินถูกปล่อยให้คุณแล้ว" : "เงินถูกคืนให้คุณแล้ว"} — กดปุ่ม “ถอนเงิน” ด้านบนเพื่อรับเข้ากระเป๋า ({TOKEN_SYMBOL})
              </p>
            )}

            {/* Timeout refund — the only fallback (no arbiter). Works while not yet released. */}
            {isForwarderB && (status === 0 || status === 1) && (
              <div className="space-y-1">
                <button className="btn-secondary" onClick={claimTimeout} disabled={loading}>
                  <RotateCcw size={14} /> คืนเงิน (หมดเวลา 7 วัน)
                </button>
                <p className="text-xs text-slate-400">
                  ใช้ได้เมื่อครบ 7 วันแล้วยังไม่มีการยืนยัน RCF (เช่น ของไม่ถึง/อีกฝ่ายเงียบ) — อัตโนมัติ ไม่ต้องมีคนกลาง
                </p>
              </div>
            )}
          </div>

          {/* Feedback */}
          {txHash && (
            <div className="flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-800">
              <CheckCircle2 size={14} /> สำเร็จ!&nbsp;
              <a href={`https://sepolia.etherscan.io/tx/${txHash}`} target="_blank" rel="noreferrer"
                className="font-mono underline flex items-center gap-1">
                ดูบน Etherscan <ExternalLink size={12} />
              </a>
            </div>
          )}
          {error && <p className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</p>}
        </div>
      )}
    </div>
  );
}

function InfoRow({ label, value, mono = false }) {
  return (
    <div>
      <p className="text-xs font-semibold text-slate-400 uppercase">{label}</p>
      <p className={`text-sm text-slate-700 ${mono ? "font-mono" : ""}`}>{value || "—"}</p>
    </div>
  );
}
