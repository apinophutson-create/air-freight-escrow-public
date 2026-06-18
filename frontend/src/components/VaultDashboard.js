"use client";
import { useState, useEffect, useCallback } from "react";
import { Lock, Coins, Clock, CheckCircle2, Banknote, RotateCcw, Users, ArrowUpRight, ArrowDownLeft } from "lucide-react";
import { getContract, getEventContract, formatToken, TOKEN_SYMBOL } from "../lib/contract";

/**
 * Aggregate "Vault" overview — shows only TOTALS (total value), readable by anyone
 * without exposing individual A<->B transactions. Pending / Completed cards are
 * clickable and drive the (privacy-scoped) list filter.
 */
export default function VaultDashboard({ statusFilter, onSelectStatus, refreshKey }) {
  const [agg, setAgg] = useState(null);

  const load = useCallback(async () => {
    try {
      const c = await getContract(false);
      const awbs = await c.getAllShipments();
      const ships = await Promise.all(awbs.map((a) => c.getShipment(a)));
      let locked = 0n, feesPending = 0n, feesDone = 0n, settled = 0n, pending = 0, completed = 0, refunded = 0;
      const senders = new Set(), receivers = new Set();
      for (const s of ships) {
        const st = Number(s.status);
        if (s.forwarderB) senders.add(s.forwarderB.toLowerCase());
        if (s.forwarderA) receivers.add(s.forwarderA.toLowerCase());
        if (st === 0 || st === 1) { locked += s.amount + s.platformFee; feesPending += s.platformFee; pending++; }
        else if (st === 3) { feesDone += s.platformFee; settled += s.amount; completed++; }
        else if (st === 4) { refunded++; }
      }
      const participants = new Set([...senders, ...receivers]); // unique wallets in either role
      setAgg({ locked, feesPending, feesDone, settled, pending, completed, refunded, senders: senders.size, receivers: receivers.size, participants: participants.size, total: ships.length });
    } catch (e) { /* read-only; ignore */ }
  }, []);

  // re-fetch on mount, when the parent bumps refreshKey, and every 20s (backstop)
  useEffect(() => {
    load();
    const id = setInterval(load, 20000);
    return () => clearInterval(id);
  }, [load, refreshKey]);

  // live refresh on contract events (bonus; public-RPC polling can be unreliable)
  useEffect(() => {
    const c = getEventContract();
    if (!c) return;
    const h = () => load();
    ["ShipmentCreated", "AWBSubmitted", "RCFConfirmed", "PaymentReleased", "Refunded"].forEach((e) => c.on(e, h));
    return () => c.removeAllListeners();
  }, [load]);

  const a = agg || { locked: 0n, feesPending: 0n, feesDone: 0n, settled: 0n, pending: 0, completed: 0, refunded: 0, senders: 0, receivers: 0, participants: 0 };

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wide">ภาพรวม Vault</h2>
        <span className="text-xs text-slate-400">ยอดรวมทั้งระบบ · Sepolia · ค่าธรรมเนียม 0.5%</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Card icon={<Lock size={18} className="text-blue-500" />}
          value={`${formatToken(a.locked)} ${TOKEN_SYMBOL}`} label="เงินที่ Lock อยู่ใน Escrow" />

        <Card icon={<Coins size={18} className="text-purple-500" />}
          value={`${formatToken(a.feesPending + a.feesDone)} ${TOKEN_SYMBOL}`} label="ค่าธรรมเนียมรวม (ทั้งระบบ)"
          sub={`รอ ${formatToken(a.feesPending)} · เก็บแล้ว ${formatToken(a.feesDone)}`} />

        <Card icon={<Clock size={18} className="text-amber-500" />}
          value={a.pending} label="รายการที่รอ"
          active={statusFilter === "pending"} onClick={() => onSelectStatus?.("pending")} />

        <Card icon={<CheckCircle2 size={18} className="text-green-500" />}
          value={a.completed} label="รายการสำเร็จ"
          active={statusFilter === "completed"} onClick={() => onSelectStatus?.("completed")} />

        <Card icon={<Banknote size={18} className="text-emerald-600" />}
          value={`${formatToken(a.settled)} ${TOKEN_SYMBOL}`} label="มูลค่าที่จ่ายสำเร็จรวม" />

        <Card icon={<RotateCcw size={18} className="text-slate-500" />}
          value={a.refunded} label="คืนเงินแล้ว (Refunded)"
          active={statusFilter === "refunded"} onClick={() => onSelectStatus?.("refunded")} />

        {/* Participants — two clear role counts (concrete, not an abstract dedup number) */}
        <div className="card p-4 flex items-center gap-3 sm:col-span-2">
          <div className="p-2 bg-slate-50 rounded-lg shrink-0"><Users size={18} className="text-indigo-500" /></div>
          <div className="min-w-0">
            <p className="text-xs text-slate-500 leading-tight mb-1">คู่ค้าในระบบ — จำนวน wallet ที่ใช้งาน (ไม่นับซ้ำ)</p>
            <div className="flex items-center gap-5">
              <span className="flex items-center gap-1.5">
                <ArrowUpRight size={15} className="text-indigo-500" />
                <span className="text-lg font-bold text-slate-800 leading-none">{a.senders}</span>
                <span className="text-xs text-slate-500">ผู้จ่าย (B)</span>
              </span>
              <span className="h-5 w-px bg-slate-200" />
              <span className="flex items-center gap-1.5">
                <ArrowDownLeft size={15} className="text-sky-500" />
                <span className="text-lg font-bold text-slate-800 leading-none">{a.receivers}</span>
                <span className="text-xs text-slate-500">ผู้รับ (A)</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Card({ icon, value, label, sub, active, onClick }) {
  const clickable = !!onClick;
  return (
    <div
      onClick={onClick}
      className={`card p-4 flex items-center gap-3 transition-all ${
        clickable ? "cursor-pointer hover:shadow-md hover:-translate-y-0.5" : ""
      } ${active ? "ring-2 ring-blue-500 bg-blue-50/40" : ""}`}
    >
      <div className="p-2 bg-slate-50 rounded-lg shrink-0">{icon}</div>
      <div className="min-w-0">
        <p className="text-lg font-bold text-slate-800 leading-tight truncate">{value}</p>
        <p className="text-xs text-slate-500 leading-tight">{label}</p>
        {sub && <p className="text-[11px] text-slate-400 mt-0.5">{sub}</p>}
        {clickable && <p className="text-[11px] text-blue-500 mt-0.5">คลิกเพื่อดูรายการ →</p>}
      </div>
    </div>
  );
}
