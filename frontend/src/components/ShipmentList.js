"use client";
import { useState, useEffect, useCallback } from "react";
import { RefreshCw, PackageSearch, Zap, Wallet, Loader2, TrendingUp } from "lucide-react";
import { getContract, getEventContract, formatToken, TOKEN_SYMBOL } from "../lib/contract";
import ShipmentCard from "./ShipmentCard";

const EVENT_MESSAGES = {
  ShipmentCreated:  (awb) => `✈ สร้างรายการใหม่ — ${awb}`,
  AWBSubmitted:     (awb) => `📄 ส่ง AWB แล้ว — ${awb}`,
  RCFConfirmed:     (awb) => `✅ ยืนยัน RCF แล้ว — ${awb}`,
  PaymentReleased:  (awb) => `💰 ปล่อยเงินสำเร็จ — ${awb}`,
  Refunded:         (awb) => `↩ คืนเงินแล้ว — ${awb}`,
  DisputeRaised:    (awb) => `⚠️ มีการแจ้งพิพาท — ${awb}`,
  DisputeResolved:  (awb) => `🔨 พิพาทสิ้นสุด — ${awb}`,
};

export default function ShipmentList({ currentAccount }) {
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("mine"); // all | mine — default ของฉัน เพื่อความเป็นส่วนตัว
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

  async function withdraw() {
    setWithdrawing(true);
    try {
      const contract = await getContract(true);
      const tx = await contract.withdraw();
      await tx.wait();
      await fetchShipments();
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
      await fetchShipments();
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
    contract.on("DisputeRaised",    (awb) => handleEvent("DisputeRaised", awb));
    contract.on("DisputeResolved",  (awb) => handleEvent("DisputeResolved", awb));

    return () => { contract.removeAllListeners(); };
  }, [fetchShipments]);

  useEffect(() => {
    fetchShipments();
  }, [fetchShipments]);

  const filtered = filter === "mine"
    ? shipments.filter(
        (s) =>
          s.forwarderA?.toLowerCase() === currentAccount?.toLowerCase() ||
          s.forwarderB?.toLowerCase() === currentAccount?.toLowerCase()
      )
    : shipments;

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
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setFilter("all")}
            title="บัญชีสาธารณะ — ข้อมูลบน blockchain เปิดให้ตรวจสอบได้ (auditability)"
            className={`text-sm px-3 py-1.5 rounded-full font-medium transition-colors ${
              filter === "all" ? "bg-blue-600 text-white" : "bg-white border text-slate-600 hover:bg-slate-50"
            }`}
          >
            บัญชีสาธารณะ ({shipments.length})
          </button>
          {currentAccount && (
            <button
              onClick={() => setFilter("mine")}
              className={`text-sm px-3 py-1.5 rounded-full font-medium transition-colors ${
                filter === "mine" ? "bg-blue-600 text-white" : "bg-white border text-slate-600 hover:bg-slate-50"
              }`}
            >
              ของฉัน
            </button>
          )}
        </div>
        <button onClick={fetchShipments} className="btn-secondary" disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          รีเฟรช
        </button>
      </div>

      {/* List */}
      {filter === "mine" && !currentAccount ? (
        <div className="text-center py-12 text-slate-400">
          <PackageSearch size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">เชื่อมต่อ MetaMask เพื่อดูรายการของคุณ</p>
          <p className="text-xs mt-1 text-slate-300">หรือกด “ทั้งหมด” เพื่อดูรายการสาธารณะทั้งหมด</p>
        </div>
      ) : loading && filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-500">
          <RefreshCw size={24} className="animate-spin mx-auto mb-2" />
          กำลังโหลด...
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-400">
          <PackageSearch size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">ยังไม่มีรายการขนส่ง</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((s) => (
            <ShipmentCard
              key={s.awbNumber}
              shipment={s}
              currentAccount={currentAccount}
              onRefresh={fetchShipments}
            />
          ))}
        </div>
      )}
    </div>
  );
}
