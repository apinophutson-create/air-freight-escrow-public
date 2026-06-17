"use client";
import { useState, useEffect, useCallback } from "react";
import { RefreshCw, PackageSearch, Zap, Wallet, Loader2, TrendingUp, X, Filter, Lock, Eye } from "lucide-react";
import { getContract, getEventContract, formatToken, TOKEN_SYMBOL } from "../lib/contract";
import ShipmentCard from "./ShipmentCard";

const EVENT_MESSAGES = {
  ShipmentCreated:  (awb) => `✈ สร้างรายการใหม่ — ${awb}`,
  AWBSubmitted:     (awb) => `📄 ส่ง AWB แล้ว — ${awb}`,
  RCFConfirmed:     (awb) => `✅ ยืนยัน RCF แล้ว — ${awb}`,
  PaymentReleased:  (awb) => `💰 ปล่อยเงินสำเร็จ — ${awb}`,
  Refunded:         (awb) => `↩ คืนเงินแล้ว — ${awb}`,
};

export default function ShipmentList({ currentAccount, statusFilter = "all", onClearStatus, refreshKey, onRefresh }) {
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("all"); // owner: all|mine · others: forced to own
  const [notifications, setNotifications] = useState([]); // live event feed
  const [pending, setPending] = useState(0n);   // pending withdrawal balance
  const [withdrawing, setWithdrawing] = useState(false);
  const [isOwner, setIsOwner] = useState(false); // connected account is platform owner
  const [fees, setFees] = useState(0n);          // totalFeesCollected (owner revenue)
  const [withdrawingFees, setWithdrawingFees] = useState(false);

  const fetchShipments = useCallback(async () => {
    setLoading(true);
    try {
      const contract = await getContract(false);
      const awbNumbers = await contract.getAllShipments();
      const results = await Promise.all(
        awbNumbers.map((awb) => contract.getShipment(awb))
      );
      setShipments(results.reverse()); // newest first
      if (currentAccount) {
        try { setPending(await contract.pendingWithdrawals(currentAccount)); } catch {}
        try {
          const [owner, collected] = await Promise.all([
            contract.owner(), contract.totalFeesCollected(),
          ]);
          setIsOwner(owner.toLowerCase() === currentAccount.toLowerCase());
          setFees(collected);
        } catch {}
      }
    } catch (err) {
      console.error("Failed to load shipments:", err);
    } finally {
      setLoading(false);
    }
  }, [currentAccount]);

  // sync() refreshes BOTH the list and the Vault dashboard (via parent refreshKey)
  const sync = onRefresh || fetchShipments;

  async function withdraw() {
    setWithdrawing(true);
    try {
      const contract = await getContract(true);
      const tx = await contract.withdraw();
      await tx.wait();
      sync();
    } catch (err) {
      console.error("Withdraw failed:", err);
    } finally {
      setWithdrawing(false);
    }
  }

  async function withdrawFees() {
    setWithdrawingFees(true);
    try {
      const contract = await getContract(true);
      const tx = await contract.withdrawFees();
      await tx.wait();
      sync();
    } catch (err) {
      console.error("Withdraw fees failed:", err);
    } finally {
      setWithdrawingFees(false);
    }
  }

  // Subscribe to all contract events for real-time updates
  useEffect(() => {
    const contract = getEventContract();
    if (!contract) return;

    function handleEvent(eventName, awb) {
      const message = EVENT_MESSAGES[eventName]?.(awb) ?? `${eventName} — ${awb}`;
      const id = Date.now() + Math.random();
      setNotifications((prev) => [{ id, message }, ...prev].slice(0, 5));
      setTimeout(() => setNotifications((prev) => prev.filter((n) => n.id !== id)), 6000);
      fetchShipments();
    }

    contract.on("ShipmentCreated",  (awb) => handleEvent("ShipmentCreated", awb));
    contract.on("AWBSubmitted",     (awb) => handleEvent("AWBSubmitted", awb));
    contract.on("RCFConfirmed",     (awb) => handleEvent("RCFConfirmed", awb));
    contract.on("PaymentReleased",  (awb) => handleEvent("PaymentReleased", awb));
    contract.on("Refunded",         (awb) => handleEvent("Refunded", awb));

    return () => { contract.removeAllListeners(); };
  }, [fetchShipments]);

  useEffect(() => {
    fetchShipments();
  }, [fetchShipments, refreshKey]);

  // Privacy: a connected party sees only their own shipments; the platform owner
  // may see all. Non-parties never see individual A<->B transactions (only the
  // aggregate totals in the Vault dashboard).
  const me = currentAccount?.toLowerCase();
  const scoped = (isOwner && filter === "all")
    ? shipments
    : shipments.filter((s) => s.forwarderA?.toLowerCase() === me || s.forwarderB?.toLowerCase() === me);
  const matchStatus = (st) =>
    statusFilter === "pending" ? (st === 0 || st === 1)
    : statusFilter === "completed" ? (st === 3)
    : statusFilter === "refunded" ? (st === 4)
    : true;
  const filtered = scoped.filter((s) => matchStatus(Number(s.status)));
  const statusLabel = statusFilter === "pending" ? "รอ"
    : statusFilter === "completed" ? "สำเร็จ"
    : statusFilter === "refunded" ? "คืนเงิน" : null;
  const ownerSeesAll = isOwner && filter === "all";
  // global count for the active status (for the "your X of total Y" hint)
  const globalForStatus = statusLabel ? shipments.filter((s) => matchStatus(Number(s.status))).length : 0;

  return (
    <div>
      {/* Live event notifications */}
      {notifications.length > 0 && (
        <div className="space-y-1.5 mb-4">
          {notifications.map((n) => (
            <div
              key={n.id}
              className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-800 animate-pulse"
            >
              <Zap size={14} className="shrink-0 text-blue-500" />
              <span className="font-medium">Live:</span>
              <span>{n.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Pending withdrawal banner (pull-over-push) */}
      {pending > 0n && (
        <div className="flex items-center justify-between gap-3 mb-4 p-3 rounded-lg bg-green-50 border border-green-200">
          <div className="flex items-center gap-2 text-sm text-green-800">
            <Wallet size={16} className="text-green-600" />
            คุณมีเงินที่ถอนได้: <strong>{formatToken(pending)} {TOKEN_SYMBOL}</strong>
          </div>
          <button className="btn-primary" onClick={withdraw} disabled={withdrawing}>
            {withdrawing ? <Loader2 size={14} className="animate-spin" /> : <Wallet size={14} />}
            ถอนเงิน (Withdraw)
          </button>
        </div>
      )}

      {/* Owner revenue panel — platform fee income (0.5% in CGX, not gas) */}
      {isOwner && (
        <div className="flex items-center justify-between gap-3 mb-4 p-3 rounded-lg bg-purple-50 border border-purple-200">
          <div className="flex items-center gap-2 text-sm text-purple-800">
            <TrendingUp size={16} className="text-purple-600" />
            รายได้ Platform (ค่าธรรมเนียม 0.5% สะสม): <strong>{formatToken(fees)} {TOKEN_SYMBOL}</strong>
          </div>
          <button className="btn-primary" onClick={withdrawFees} disabled={withdrawingFees || fees === 0n}>
            {withdrawingFees ? <Loader2 size={14} className="animate-spin" /> : <TrendingUp size={14} />}
            ถอนค่าธรรมเนียม
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center justify-between mb-4 gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {isOwner ? (
            <>
              <FilterPill active={filter === "all"} onClick={() => setFilter("all")}>ทั้งหมด (owner)</FilterPill>
              <FilterPill active={filter === "mine"} onClick={() => setFilter("mine")}>ของฉัน</FilterPill>
            </>
          ) : (
            <span className="text-sm px-3 py-1.5 rounded-full font-medium bg-blue-600 text-white">รายการของฉัน</span>
          )}
          {statusLabel && (
            <button onClick={() => onClearStatus?.()} title="ล้างตัวกรอง"
              className="text-sm px-3 py-1.5 rounded-full font-medium bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200 transition-colors flex items-center gap-1.5">
              <Filter size={12} className="text-slate-400" />
              {statusLabel}
              <X size={13} className="text-slate-500" />
            </button>
          )}
        </div>
        <button onClick={sync} className="btn-secondary" disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          รีเฟรช
        </button>
      </div>

      {/* Privacy remark */}
      {currentAccount && (
        <p className="flex items-center gap-1.5 text-xs text-slate-400 mb-2">
          {ownerSeesAll ? (
            <><Eye size={13} className="text-slate-400 shrink-0" /> โหมดเจ้าของระบบ (Owner) — เห็นทุกรายการในระบบเพื่อการตรวจสอบ</>
          ) : (
            <><Lock size={13} className="text-slate-400 shrink-0" /> เพื่อความเป็นส่วนตัว แสดงเฉพาะรายการที่ wallet ของคุณเกี่ยวข้องเท่านั้น — ผู้อื่นเห็นได้เฉพาะยอดรวมใน Vault</>
          )}
        </p>
      )}

      {/* "your X of total Y" hint when a status card is clicked */}
      {currentAccount && statusLabel && !ownerSeesAll && (
        <p className="text-xs text-slate-500 mb-3 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
          แสดงเฉพาะของคุณ <strong>{filtered.length}</strong> รายการ จากทั้งหมด <strong>{globalForStatus}</strong> รายการสถานะ “{statusLabel}” ในระบบ
        </p>
      )}

      {/* List */}
      {!currentAccount ? (
        <div className="text-center py-12 text-slate-400">
          <PackageSearch size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">เชื่อมต่อ MetaMask เพื่อดูรายการของคุณ</p>
          <p className="text-xs mt-1 text-slate-300">ยอดรวมทั้งระบบดูได้ที่การ์ด “ภาพรวม Vault” ด้านบน</p>
        </div>
      ) : loading && filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-500">
          <RefreshCw size={24} className="animate-spin mx-auto mb-2" />
          กำลังโหลด...
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-400">
          <PackageSearch size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">{statusLabel ? `ไม่มีรายการสถานะ “${statusLabel}”` : "ยังไม่มีรายการขนส่ง"}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((s) => (
            <ShipmentCard
              key={s.awbNumber}
              shipment={s}
              currentAccount={currentAccount}
              isOwner={isOwner}
              onRefresh={sync}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function FilterPill({ active, onClick, children }) {
  return (
    <button onClick={onClick}
      className={`text-sm px-3 py-1.5 rounded-full font-medium transition-colors ${
        active ? "bg-blue-600 text-white" : "bg-white border text-slate-600 hover:bg-slate-50"
      }`}>
      {children}
    </button>
  );
}
