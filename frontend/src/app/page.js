"use client";
import { useState } from "react";
import Link from "next/link";
import { Plane, Lock, FileCheck, Zap, ArrowRight, ChevronDown, ChevronUp, Radio } from "lucide-react";
import WalletConnect from "../components/WalletConnect";
import CreateShipmentForm from "../components/CreateShipmentForm";
import ShipmentList from "../components/ShipmentList";
import StatsBar from "../components/StatsBar";
import { CONTRACT_ADDRESS } from "../lib/contract";

export default function Home() {
  const [account, setAccount] = useState(null);
  const [tab, setTab] = useState("list");
  const [refreshKey, setRefreshKey] = useState(0);
  const [showHow, setShowHow] = useState(true);

  function refresh() { setRefreshKey((k) => k + 1); setTab("list"); }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-blue-600 text-white p-2 rounded-xl">
              <Plane size={20} />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-800 leading-none">Air Freight Escrow</h1>
              <p className="text-xs text-slate-500">Blockchain Payment System · Sepolia Testnet</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/oracle" target="_blank" rel="noreferrer" className="btn-secondary text-sm hidden sm:flex">
              <Radio size={14} /> Oracle Panel
            </Link>
            <WalletConnect onConnected={setAccount} />
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">

        {/* How it works — collapsible */}
        <div className="card overflow-hidden">
          <button
            className="w-full flex items-center justify-between px-5 py-4 hover:bg-slate-50 transition-colors"
            onClick={() => setShowHow((v) => !v)}
          >
            <span className="text-sm font-bold text-slate-700 tracking-wide uppercase">
              วิธีการทำงาน
            </span>
            {showHow ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
          </button>

          {showHow && (
            <div className="px-5 pb-6">
              {/* Party labels */}
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-2 text-center">
                  <p className="text-xs font-bold text-blue-700">Forwarder B 🇸🇬 Singapore</p>
                  <p className="text-xs text-blue-500">ผู้ซื้อ / ผู้จ่ายเงิน</p>
                </div>
                <div className="bg-indigo-50 border border-indigo-200 rounded-lg px-4 py-2 text-center">
                  <p className="text-xs font-bold text-indigo-700">Forwarder A 🇹🇭 Thailand</p>
                  <p className="text-xs text-indigo-500">ผู้ขาย / ผู้รับเงิน</p>
                </div>
              </div>

              {/* Steps */}
              <div className="flex items-start gap-2">
                <Step
                  n="1"
                  icon={<Lock size={20} />}
                  color="blue"
                  title="ล็อคเงิน"
                  who="Forwarder B"
                  details={[
                    "B สร้าง shipment และล็อคเงิน (stablecoin CGX) เข้า Smart Contract",
                    "A เห็นว่าเงินอยู่ใน contract แน่นอน ไม่หายไปไหน",
                    "ไม่มีธนาคารกลาง ไม่ต้องส่ง Swift transfer",
                  ]}
                />
                <div className="mt-8 text-slate-300"><ArrowRight size={20} /></div>
                <Step
                  n="2"
                  icon={<FileCheck size={20} />}
                  color="indigo"
                  title="ส่งสินค้า + AWB"
                  who="Forwarder A"
                  details={[
                    "A เห็นเงินล็อคอยู่ → ส่งสินค้าขึ้นเครื่อง",
                    "ออกเอกสาร Air Waybill (AWB) ให้ B",
                    "สายการบินบันทึกสถานะ: BKD→RCS→MAN→DEP",
                  ]}
                />
                <div className="mt-8 text-slate-300"><ArrowRight size={20} /></div>
                <Step
                  n="3"
                  icon={<Plane size={20} />}
                  color="sky"
                  title="บินและมาถึง"
                  who="Airline"
                  details={[
                    "เครื่องบินออก (DEP) → ลงจอด (ARR)",
                    "ขนสินค้าออกจากเครื่อง (RCF)",
                    "Oracle อ่านสถานะ RCF จาก API สายการบิน",
                  ]}
                />
                <div className="mt-8 text-slate-300"><ArrowRight size={20} /></div>
                <Step
                  n="4"
                  icon={<Zap size={20} />}
                  color="green"
                  title="ปล่อยเงินอัตโนมัติ"
                  who="Smart Contract"
                  details={[
                    "Contract ตรวจเจอสถานะ RCF → ปล่อยเงินทันที",
                    "A ได้รับเงิน CGX อัตโนมัติ (กดถอนเข้ากระเป๋า) ไม่ต้องรอ B กด",
                    "มีประวัติบน blockchain ตรวจสอบได้ตลอด",
                  ]}
                />
              </div>

              <div className="mt-4 bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 text-xs text-amber-700">
                <strong>สำคัญ:</strong> Smart Contract ทำหน้าที่เป็น trusted third party อัตโนมัติ — ไม่มีใครสามารถยักยอกเงินได้ แม้แต่เจ้าของระบบ
              </div>
            </div>
          )}
        </div>

        {/* Stats */}
        <StatsBar />

        {/* Tabs */}
        <div className="flex gap-2 border-b border-slate-200">
          <TabBtn active={tab === "list"} onClick={() => setTab("list")}>
            รายการขนส่ง
          </TabBtn>
          {account && (
            <TabBtn active={tab === "create"} onClick={() => setTab("create")}>
              + สร้างรายการใหม่
            </TabBtn>
          )}
        </div>

        {/* Content */}
        {tab === "create" && account ? (
          <CreateShipmentForm account={account} onCreated={refresh} />
        ) : (
          <ShipmentList key={refreshKey} currentAccount={account} />
        )}

        {!account && tab !== "list" && (
          <div className="text-center py-10 text-slate-500 text-sm">
            กรุณาเชื่อมต่อ MetaMask ก่อน
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="mt-10 border-t border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <span>Air Freight Escrow · Blockchain-Based Trust System · Ethereum Sepolia Testnet</span>
          {CONTRACT_ADDRESS && (
            <a
              href={`https://sepolia.etherscan.io/address/${CONTRACT_ADDRESS}`}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-blue-400 hover:text-blue-600 hover:underline"
            >
              Contract: {CONTRACT_ADDRESS.slice(0, 10)}...{CONTRACT_ADDRESS.slice(-6)}
            </a>
          )}
        </div>
      </footer>
    </div>
  );
}

function Step({ n, icon, color, title, who, details }) {
  const colors = {
    blue:  { bg: "bg-blue-600",   ring: "ring-blue-200",   text: "text-blue-600",   light: "bg-blue-50" },
    indigo:{ bg: "bg-indigo-600", ring: "ring-indigo-200", text: "text-indigo-600", light: "bg-indigo-50" },
    sky:   { bg: "bg-sky-500",    ring: "ring-sky-200",    text: "text-sky-600",    light: "bg-sky-50" },
    green: { bg: "bg-green-600",  ring: "ring-green-200",  text: "text-green-600",  light: "bg-green-50" },
  };
  const c = colors[color];
  return (
    <div className={`flex-1 rounded-xl ${c.light} ring-1 ${c.ring} p-3`}>
      <div className="flex items-center gap-2 mb-2">
        <div className={`${c.bg} text-white w-7 h-7 rounded-full flex items-center justify-center shrink-0`}>
          {icon}
        </div>
        <div>
          <p className="text-xs font-bold text-slate-700 leading-none">{title}</p>
          <p className={`text-xs ${c.text} leading-none mt-0.5`}>{who}</p>
        </div>
      </div>
      <ul className="space-y-1">
        {details.map((d, i) => (
          <li key={i} className="text-xs text-slate-600 flex gap-1">
            <span className="text-slate-300 shrink-0">›</span>
            {d}
          </li>
        ))}
      </ul>
    </div>
  );
}

function TabBtn({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
        active
          ? "border-blue-600 text-blue-600"
          : "border-transparent text-slate-500 hover:text-slate-700"
      }`}
    >
      {children}
    </button>
  );
}
