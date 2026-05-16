"use client";
import { useState } from "react";
import { ethers } from "ethers";
import { PlaneTakeoff, Loader2, CheckCircle2 } from "lucide-react";
import { getContract } from "../lib/contract";

const INITIAL = {
  awbNumber: "",
  forwarderA: "",
  flightNumber: "",
  origin: "BKK",
  destination: "SIN",
  cargoDesc: "",
  amountEth: "",
};

export default function CreateShipmentForm({ onCreated }) {
  const [form, setForm] = useState(INITIAL);
  const [loading, setLoading] = useState(false);
  const [txHash, setTxHash] = useState("");
  const [error, setError] = useState("");

  function set(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setTxHash("");
    setLoading(true);
    try {
      const contract = await getContract(true);
      const value = ethers.parseEther(form.amountEth);
      const tx = await contract.createShipment(
        form.awbNumber,
        form.forwarderA,
        form.flightNumber,
        form.origin,
        form.destination,
        form.cargoDesc,
        { value }
      );
      setTxHash(tx.hash);
      await tx.wait();
      setForm(INITIAL);
      onCreated?.();
    } catch (err) {
      setError(err.reason || err.message || "Transaction failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card p-6">
      <div className="flex items-center gap-2 mb-5">
        <PlaneTakeoff size={20} className="text-blue-600" />
        <h2 className="text-lg font-bold text-slate-800">สร้างรายการขนส่งใหม่</h2>
        <span className="text-xs text-slate-500">(Forwarder B — สิงคโปร์)</span>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="label">AWB Number</label>
          <input className="input" placeholder="เช่น TG-12345678" value={form.awbNumber} onChange={set("awbNumber")} required />
        </div>

        <div>
          <label className="label">Flight Number</label>
          <input className="input" placeholder="เช่น TG401" value={form.flightNumber} onChange={set("flightNumber")} required />
        </div>

        <div className="sm:col-span-2">
          <label className="label">Forwarder A Address (ไทย)</label>
          <input className="input font-mono" placeholder="0x..." value={form.forwarderA} onChange={set("forwarderA")} required />
        </div>

        <div>
          <label className="label">ต้นทาง (Origin IATA)</label>
          <input className="input" placeholder="BKK" value={form.origin} onChange={set("origin")} required />
        </div>

        <div>
          <label className="label">ปลายทาง (Destination IATA)</label>
          <input className="input" placeholder="SIN" value={form.destination} onChange={set("destination")} required />
        </div>

        <div className="sm:col-span-2">
          <label className="label">รายละเอียดสินค้า (Cargo)</label>
          <input className="input" placeholder="เช่น Electronics - 100kg" value={form.cargoDesc} onChange={set("cargoDesc")} required />
        </div>

        <div>
          <label className="label">จำนวนเงิน (ETH)</label>
          <input className="input" type="number" step="0.001" min="0.001" placeholder="0.05" value={form.amountEth} onChange={set("amountEth")} required />
          <p className="text-xs text-slate-400 mt-1">ค่าธรรมเนียม Platform 0.5% จะถูกหักอัตโนมัติ</p>
        </div>

        <div className="flex items-end">
          <button type="submit" className="btn-primary w-full justify-center" disabled={loading}>
            {loading ? <><Loader2 size={16} className="animate-spin" />กำลังล็อคเงิน...</> : "ล็อคเงินใน Escrow"}
          </button>
        </div>

        {txHash && (
          <div className="sm:col-span-2 flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-800">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>สำเร็จ! Tx:&nbsp;
              <a
                href={`https://sepolia.etherscan.io/tx/${txHash}`}
                target="_blank"
                rel="noreferrer"
                className="font-mono underline break-all"
              >
                {txHash.slice(0, 20)}…
              </a>
            </span>
          </div>
        )}

        {error && (
          <div className="sm:col-span-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {error}
          </div>
        )}
      </form>
    </div>
  );
}
