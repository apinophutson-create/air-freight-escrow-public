"use client";
import { useState } from "react";
import { ethers } from "ethers";
import {
  FileText, CheckCircle2, AlertTriangle, RotateCcw,
  ChevronDown, ChevronUp, Loader2, ExternalLink, Plane
} from "lucide-react";
import StatusBadge from "./StatusBadge";
import { getContract, formatEth, shortenAddress, formatDate, hashDocument } from "../lib/contract";

export default function ShipmentCard({ shipment, currentAccount, onRefresh }) {
  const [expanded, setExpanded] = useState(false);
  const [awbContent, setAwbContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [txHash, setTxHash] = useState("");
  const [error, setError] = useState("");

  const s = shipment;
  const isForwarderA = currentAccount?.toLowerCase() === s.forwarderA?.toLowerCase();
  const isForwarderB = currentAccount?.toLowerCase() === s.forwarderB?.toLowerCase();

  async function act(fn) {
    setError("");
    setTxHash("");
    setLoading(true);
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

  function submitAWB() {
    if (!awbContent.trim()) { setError("กรุณากรอกเนื้อหา AWB"); return; }
    act((c) => c.submitAWB(s.awbNumber, hashDocument(awbContent)));
  }

  function confirmByB()  { act((c) => c.confirmByForwarderB(s.awbNumber)); }
  function raiseDispute(){ act((c) => c.raiseDispute(s.awbNumber)); }
  function claimTimeout(){ act((c) => c.claimTimeout(s.awbNumber)); }

  // Demo trigger — เรียก serverless Oracle (server เซ็น tx ด้วย oracle wallet)
  // จำลองว่าสายการบินยืนยันสถานะ RCF → contract ปล่อยเงินอัตโนมัติ ผู้กดไม่เสีย gas
  async function simulateRCF() {
    setError("");
    setTxHash("");
    setLoading(true);
    try {
      const res = await fetch("/api/oracle/confirm-rcf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ awbNumber: s.awbNumber }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "ปล่อยเงินไม่สำเร็จ");
      setTxHash(data.txHash);
      onRefresh?.();
    } catch (err) {
      setError(err.message || "ปล่อยเงินไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center justify-between p-4 cursor-pointer hover:bg-slate-50 transition-colors"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="text-blue-600 shrink-0">✈</div>
          <div className="min-w-0">
            <p className="font-bold text-slate-800">{s.awbNumber}</p>
            <p className="text-xs text-slate-500">{s.flightNumber} · {s.origin} → {s.destination}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <StatusBadge status={Number(s.status)} />
          <span className="font-mono text-sm font-semibold text-slate-700">
            {formatEth(s.amount)} ETH
          </span>
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </div>
      </div>

      {/* Detail */}
      {expanded && (
        <div className="border-t border-slate-100 p-4 space-y-4">
          {/* Info grid */}
          <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
            <InfoRow label="Forwarder A (ไทย)" value={shortenAddress(s.forwarderA)} mono />
            <InfoRow label="Forwarder B (สิงคโปร์)" value={shortenAddress(s.forwarderB)} mono />
            <InfoRow label="ล็อคเงิน" value={`${formatEth(s.amount)} ETH`} />
            <InfoRow label="ค่าธรรมเนียม" value={`${formatEth(s.platformFee)} ETH`} />
            <InfoRow label="สินค้า" value={s.cargoDescription} />
            <InfoRow label="สร้างเมื่อ" value={formatDate(s.createdAt)} />
            {s.awbSubmittedAt > 0n && (
              <InfoRow label="ส่ง AWB เมื่อ" value={formatDate(s.awbSubmittedAt)} />
            )}
            {s.awbDocHash && s.awbDocHash !== ethers.ZeroHash && (
              <div className="col-span-2">
                <span className="text-xs font-semibold text-slate-500 uppercase">AWB Doc Hash</span>
                <p className="font-mono text-xs text-slate-600 break-all mt-0.5">{s.awbDocHash}</p>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="space-y-3 pt-2 border-t border-slate-100">

            {/* Forwarder A: Submit AWB */}
            {isForwarderA && Number(s.status) === 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  คุณเห็นว่าเงินถูกล็อคแล้ว — ส่งเอกสาร AWB เพื่อรับเงิน
                </p>
                <textarea
                  className="input h-20 resize-none"
                  placeholder="วาง AWB document content ที่นี่ (จะถูก hash ก่อนบันทึก)"
                  value={awbContent}
                  onChange={(e) => setAwbContent(e.target.value)}
                />
                <button className="btn-primary" onClick={submitAWB} disabled={loading}>
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
                  ส่ง AWB Hash ขึ้น Blockchain
                </button>
              </div>
            )}

            {/* Forwarder B: Confirm receipt */}
            {isForwarderB && Number(s.status) === 1 && (
              <div>
                <p className="text-sm font-medium text-slate-700 mb-2">
                  ได้รับ AWB เรียบร้อย — ยืนยันเพื่อปล่อยเงินให้ Forwarder A
                </p>
                <button className="btn-success" onClick={confirmByB} disabled={loading}>
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  ยืนยันรับ AWB (ปล่อยเงิน)
                </button>
              </div>
            )}

            {/* Raise Dispute */}
            {(isForwarderA || isForwarderB) && (Number(s.status) === 0 || Number(s.status) === 1) && (
              <button className="btn-danger" onClick={raiseDispute} disabled={loading}>
                <AlertTriangle size={14} />
                แจ้งข้อพิพาท
              </button>
            )}

            {/* Timeout */}
            {isForwarderB && Number(s.status) === 0 && (
              <button className="btn-secondary" onClick={claimTimeout} disabled={loading}>
                <RotateCcw size={14} />
                คืนเงิน (หมดเวลา 7 วัน)
              </button>
            )}

            {/* Demo / Oracle simulation — ปุ่มทดสอบในหน้าเดียว (status 0=Pending, 1=AWB) */}
            {(Number(s.status) === 0 || Number(s.status) === 1) && (
              <div className="rounded-lg border border-dashed border-sky-300 bg-sky-50/60 p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-700">
                  <Plane size={14} />
                  โหมดทดสอบ — จำลองสายการบิน (Oracle)
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  กดเพื่อจำลองว่าสายการบินยืนยันสถานะ <strong>RCF</strong> (สินค้าถึงปลายทาง) —
                  ระบบ Oracle บนเซิร์ฟเวอร์จะเรียก <code>confirmRCF()</code> ให้ Smart Contract ปล่อยเงินอัตโนมัติ
                  (ไม่ต้องรัน oracle แยก · ผู้กดไม่เสีย gas)
                </p>
                <button className="btn-primary w-full justify-center" onClick={simulateRCF} disabled={loading}>
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <Plane size={14} />}
                  🛫 จำลองสายการบินยืนยัน RCF → ปล่อยเงิน
                </button>
              </div>
            )}
          </div>

          {/* Feedback */}
          {txHash && (
            <div className="flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-800">
              <CheckCircle2 size={14} />
              สำเร็จ!&nbsp;
              <a
                href={`https://sepolia.etherscan.io/tx/${txHash}`}
                target="_blank"
                rel="noreferrer"
                className="font-mono underline flex items-center gap-1"
              >
                ดูบน Etherscan <ExternalLink size={12} />
              </a>
            </div>
          )}
          {error && (
            <p className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</p>
          )}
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
