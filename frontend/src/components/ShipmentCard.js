"use client";
import { useState } from "react";
import { ethers } from "ethers";
import {
  FileText, CheckCircle2, XCircle, AlertTriangle, RotateCcw,
  ChevronDown, ChevronUp, Loader2, ExternalLink, ShieldCheck,
} from "lucide-react";
import StatusBadge from "./StatusBadge";
import {
  getContract, formatToken, shortenAddress, formatDate, hashDocument, TOKEN_SYMBOL,
} from "../lib/contract";

export default function ShipmentCard({ shipment, currentAccount, onRefresh }) {
  const [expanded, setExpanded] = useState(false);
  const [awbContent, setAwbContent] = useState("");      // A: document to submit
  const [verifyContent, setVerifyContent] = useState(""); // B: document to verify
  const [loading, setLoading] = useState(false);
  const [txHash, setTxHash] = useState("");
  const [error, setError] = useState("");

  const s = shipment;
  const isForwarderA = currentAccount?.toLowerCase() === s.forwarderA?.toLowerCase();
  const isForwarderB = currentAccount?.toLowerCase() === s.forwarderB?.toLowerCase();
  const hasDocHash = s.awbDocHash && s.awbDocHash !== ethers.ZeroHash;

  // B-side AWB hash verification (off-chain doc vs on-chain hash)
  const computedHash = verifyContent.trim() ? hashDocument(verifyContent) : null;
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

  function submitAWB() {
    if (!awbContent.trim()) { setError("กรุณากรอกเนื้อหา AWB"); return; }
    act((c) => c.submitAWB(s.awbNumber, hashDocument(awbContent)));
  }
  function confirmByB()  { act((c) => c.confirmByForwarderB(s.awbNumber)); }
  function raiseDispute(){ act((c) => c.raiseDispute(s.awbNumber)); }
  function claimTimeout(){ act((c) => c.claimTimeout(s.awbNumber)); }
  function withdraw()    { act((c) => c.withdraw()); }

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
          <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
            <InfoRow label="Forwarder A (ผู้รับเงิน)" value={shortenAddress(s.forwarderA)} mono />
            <InfoRow label="Forwarder B (ผู้จ่ายเงิน)" value={shortenAddress(s.forwarderB)} mono />
            <InfoRow label="ล็อคเงิน" value={`${formatToken(s.amount)} ${TOKEN_SYMBOL}`} />
            <InfoRow label="ค่าธรรมเนียม" value={`${formatToken(s.platformFee)} ${TOKEN_SYMBOL}`} />
            <InfoRow label="สินค้า" value={s.cargoDescription} />
            <InfoRow label="สร้างเมื่อ" value={formatDate(s.createdAt)} />
            {s.awbSubmittedAt > 0n && <InfoRow label="ส่ง AWB เมื่อ" value={formatDate(s.awbSubmittedAt)} />}
            {status === 1 && (
              <InfoRow label="RCF attestations" value={`${Number(s.confirmations)} ยืนยันแล้ว`} />
            )}
            {hasDocHash && (
              <div className="col-span-2">
                <span className="text-xs font-semibold text-slate-500 uppercase">AWB Doc Hash</span>
                <p className="font-mono text-xs text-slate-600 break-all mt-0.5">{s.awbDocHash}</p>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="space-y-3 pt-2 border-t border-slate-100">

            {/* Forwarder A: Submit AWB */}
            {isForwarderA && status === 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-700">คุณเห็นว่าเงินถูกล็อคแล้ว — ส่งเอกสาร AWB เพื่อรับเงิน</p>
                <textarea className="input h-20 resize-none"
                  placeholder="วาง AWB document content ที่นี่ (จะถูก hash ก่อนบันทึก)"
                  value={awbContent} onChange={(e) => setAwbContent(e.target.value)} />
                <button className="btn-primary" onClick={submitAWB} disabled={loading}>
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
                  ส่ง AWB Hash ขึ้น Blockchain
                </button>
              </div>
            )}

            {/* Forwarder B: verify AWB doc + confirm receipt */}
            {isForwarderB && status === 1 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  ตรวจสอบเอกสาร AWB ที่ A ส่งมา (นอก chain) ว่าตรงกับ hash บน chain ไหม ก่อนยืนยันปล่อยเงิน
                </p>
                <textarea className="input h-20 resize-none"
                  placeholder="วางเอกสาร AWB ที่ได้รับจาก Forwarder A เพื่อตรวจสอบ"
                  value={verifyContent} onChange={(e) => setVerifyContent(e.target.value)} />
                {computedHash && (
                  hashMatches ? (
                    <p className="text-xs text-green-700 flex items-center gap-1">
                      <ShieldCheck size={14} /> เอกสารตรงกับ hash บน blockchain ✓ (เอกสารไม่ถูกแก้ไข)
                    </p>
                  ) : (
                    <p className="text-xs text-red-600 flex items-center gap-1">
                      <XCircle size={14} /> ไม่ตรง! เอกสารถูกแก้ไขหรือไม่ใช่ฉบับเดียวกัน
                    </p>
                  )
                )}
                <button className="btn-success" onClick={confirmByB} disabled={loading}>
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  ยืนยันรับ AWB (ปล่อยเงิน)
                </button>
              </div>
            )}

            {/* Withdraw (pull-over-push) — payee pulls credited funds */}
            {((isForwarderA && status === 3) || (isForwarderB && status === 4)) && (
              <div className="rounded-lg bg-green-50 border border-green-200 p-3 space-y-2">
                <p className="text-sm text-green-800">
                  {status === 3 ? "เงินถูกปล่อยให้คุณแล้ว" : "เงินถูกคืนให้คุณแล้ว"} — กดถอนเข้ากระเป๋า ({TOKEN_SYMBOL})
                </p>
                <button className="btn-primary" onClick={withdraw} disabled={loading}>
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  ถอนเงิน (Withdraw)
                </button>
              </div>
            )}

            {/* Raise Dispute */}
            {(isForwarderA || isForwarderB) && (status === 0 || status === 1) && (
              <button className="btn-danger" onClick={raiseDispute} disabled={loading}>
                <AlertTriangle size={14} /> แจ้งข้อพิพาท
              </button>
            )}

            {/* Timeout */}
            {isForwarderB && status === 0 && (
              <button className="btn-secondary" onClick={claimTimeout} disabled={loading}>
                <RotateCcw size={14} /> คืนเงิน (หมดเวลา 7 วัน)
              </button>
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
