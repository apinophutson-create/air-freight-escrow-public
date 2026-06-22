"use client";
import { useState, useEffect, useCallback } from "react";
import { PlaneTakeoff, Loader2, CheckCircle2, Coins, Droplet, PlusCircle } from "lucide-react";
import {
  getContract, getTokenContract, parseToken, formatToken,
  CONTRACT_ADDRESS, TOKEN_ADDRESS, TOKEN_SYMBOL, TOKEN_DECIMALS,
} from "../lib/contract";

const INITIAL = {
  awbNumber: "",
  forwarderA: "",
  flightNumber: "",
  flightDate: "",
  origin: "BKK",
  destination: "SIN",
  cargoDesc: "",
  amount: "",
};

export default function CreateShipmentForm({ account, onCreated }) {
  const [form, setForm] = useState(INITIAL);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState("");        // "approve" | "create"
  const [txHash, setTxHash] = useState("");
  const [error, setError] = useState("");
  const [balance, setBalance] = useState(null);
  const [fauceting, setFauceting] = useState(false);

  const loadBalance = useCallback(async () => {
    if (!account) return;
    try {
      const token = await getTokenContract(false);
      setBalance(await token.balanceOf(account));
    } catch {}
  }, [account]);

  useEffect(() => { loadBalance(); }, [loadBalance]);

  function set(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  async function addToWallet() {
    setError("");
    try {
      await window.ethereum?.request({
        method: "wallet_watchAsset",
        params: { type: "ERC20", options: { address: TOKEN_ADDRESS, symbol: TOKEN_SYMBOL, decimals: TOKEN_DECIMALS } },
      });
    } catch (err) {
      setError(err.message || "เพิ่ม token ไม่สำเร็จ");
    }
  }

  async function getFaucet() {
    setError(""); setFauceting(true);
    try {
      // Serverless faucet: owner wallet mints CGX to the user — no 24h cooldown,
      // requestable anytime, and the user pays no gas.
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to: account }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Faucet failed");
      await loadBalance();
    } catch (err) {
      setError(err.message || "Faucet failed");
    } finally {
      setFauceting(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(""); setTxHash(""); setLoading(true);
    try {
      const amount = parseToken(form.amount);

      // Step 1: approve the escrow to pull tokens (ERC-20 allowance)
      const token = await getTokenContract(true);
      const allowance = await token.allowance(account, CONTRACT_ADDRESS);
      if (allowance < amount) {
        setStep("approve");
        const txA = await token.approve(CONTRACT_ADDRESS, amount);
        await txA.wait();
      }

      // Step 2: escrow the funds (flight no. + date combined into the flight field)
      setStep("create");
      const flight = form.flightDate ? `${form.flightNumber} · ${form.flightDate}` : form.flightNumber;
      const escrow = await getContract(true);
      const tx = await escrow.createShipment(
        form.awbNumber, form.forwarderA, flight,
        form.origin, form.destination, form.cargoDesc, amount,
      );
      setTxHash(tx.hash);
      await tx.wait();
      setForm(INITIAL);
      await loadBalance();
      onCreated?.();
    } catch (err) {
      setError(err.reason || err.message || "Transaction failed");
    } finally {
      setLoading(false);
      setStep("");
    }
  }

  return (
    <div className="card p-6">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2">
          <PlaneTakeoff size={20} className="text-blue-600" />
          <h2 className="text-lg font-bold text-slate-800">สร้างรายการขนส่งใหม่</h2>
          <span className="text-xs text-slate-500">(Forwarder B — ผู้จ่ายเงิน)</span>
        </div>
        {account && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <Coins size={14} className="text-amber-500" />
              {balance !== null ? formatToken(balance) : "…"} {TOKEN_SYMBOL}
            </span>
            <button type="button" onClick={getFaucet} disabled={fauceting} className="btn-secondary text-xs py-1">
              {fauceting ? <Loader2 size={12} className="animate-spin" /> : <Droplet size={12} />}
              ขอ {TOKEN_SYMBOL} ฟรี
            </button>
            <button type="button" onClick={addToWallet} className="btn-secondary text-xs py-1" title="เพิ่ม CGX ใน MetaMask">
              <PlusCircle size={12} /> เพิ่มใน MetaMask
            </button>
          </div>
        )}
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
          <label className="label">วันบิน (Flight Date)</label>
          <input className="input" type="date" value={form.flightDate} onChange={set("flightDate")} />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Forwarder A Address (ผู้รับเงิน)</label>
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
          <label className="label">จำนวนเงิน ({TOKEN_SYMBOL})</label>
          <input className="input" type="number" step="1" min="1" placeholder="1000" value={form.amount} onChange={set("amount")} required />
          <p className="text-xs text-slate-400 mt-1">ชำระด้วย stablecoin {TOKEN_SYMBOL} · ค่าธรรมเนียม 0.5% หักอัตโนมัติ</p>
        </div>
        <div className="flex items-end">
          <button type="submit" className="btn-primary w-full justify-center" disabled={loading}>
            {loading
              ? <><Loader2 size={16} className="animate-spin" />{step === "approve" ? "กำลังอนุมัติ (approve)…" : "กำลังล็อคเงิน…"}</>
              : "อนุมัติ + ล็อคเงินใน Escrow"}
          </button>
        </div>

        {loading && step === "approve" && (
          <p className="sm:col-span-2 text-xs text-slate-500">
            ขั้นที่ 1/2 — อนุมัติให้ Smart Contract ดึง {TOKEN_SYMBOL} (มาตรฐาน ERC-20 ต้อง approve ก่อน)
          </p>
        )}

        {txHash && (
          <div className="sm:col-span-2 flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-800">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>สำเร็จ! Tx:&nbsp;
              <a href={`https://sepolia.etherscan.io/tx/${txHash}`} target="_blank" rel="noreferrer" className="font-mono underline break-all">
                {txHash.slice(0, 20)}…
              </a>
            </span>
          </div>
        )}
        {error && (
          <div className="sm:col-span-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
        )}
      </form>
    </div>
  );
}
