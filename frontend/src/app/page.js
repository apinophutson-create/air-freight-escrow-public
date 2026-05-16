"use client";
import { useState } from "react";
import { Plane, Lock, FileCheck, Zap, Info } from "lucide-react";
import WalletConnect from "../components/WalletConnect";
import CreateShipmentForm from "../components/CreateShipmentForm";
import ShipmentList from "../components/ShipmentList";
import StatsBar from "../components/StatsBar";
import { CONTRACT_ADDRESS } from "../lib/contract";

export default function Home() {
  const [account, setAccount] = useState(null);
  const [tab, setTab] = useState("list"); // list | create
  const [refreshKey, setRefreshKey] = useState(0);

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
              <h1 className="text-base font-bold text-slate-800 leading-none">
                Air Freight Escrow
              </h1>
              <p className="text-xs text-slate-500">Blockchain Payment System</p>
            </div>
          </div>
          <WalletConnect onConnected={setAccount} />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">

        {/* How it works */}
        <div className="card p-4">
          <div className="flex items-center gap-2 mb-3">
            <Info size={16} className="text-blue-500" />
            <span className="text-sm font-semibold text-slate-700">วิธีการทำงาน</span>
          </div>
          <div className="grid grid-cols-3 gap-4 text-center">
            <Step n="1" icon={<Lock size={18} />} color="blue"
              title="ล็อคเงิน"
              desc="Forwarder B (SIN) ฝากเงิน ETH เข้า Smart Contract" />
            <Step n="2" icon={<FileCheck size={18} />} color="indigo"
              title="ส่ง AWB"
              desc="Forwarder A (TH) เห็นเงินล็อค → ส่งเอกสาร AWB อย่างปลอดภัย" />
            <Step n="3" icon={<Zap size={18} />} color="green"
              title="จ่ายทันที"
              desc="B ยืนยัน / Oracle ตรวจ RCF → Smart Contract ปล่อยเงินอัตโนมัติ" />
          </div>
        </div>

        {/* Stats */}
        <StatsBar />

        {/* Contract info */}
        {CONTRACT_ADDRESS && (
          <div className="flex items-center gap-2 text-xs text-slate-500 bg-white border rounded-lg px-3 py-2">
            <span className="font-semibold">Contract:</span>
            <a
              href={`https://sepolia.etherscan.io/address/${CONTRACT_ADDRESS}`}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-blue-600 hover:underline break-all"
            >
              {CONTRACT_ADDRESS}
            </a>
          </div>
        )}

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
          <CreateShipmentForm onCreated={refresh} />
        ) : (
          <ShipmentList key={refreshKey} currentAccount={account} />
        )}

        {!account && tab !== "list" && (
          <div className="text-center py-10 text-slate-500 text-sm">
            กรุณาเชื่อมต่อ MetaMask ก่อน
          </div>
        )}
      </main>

      <footer className="text-center text-xs text-slate-400 py-6">
        Air Freight Escrow · Blockchain-Based Trust System · Ethereum Sepolia Testnet
      </footer>
    </div>
  );
}

function Step({ n, icon, color, title, desc }) {
  const colors = {
    blue:  "bg-blue-100 text-blue-600",
    indigo: "bg-indigo-100 text-indigo-600",
    green: "bg-green-100 text-green-600",
  };
  return (
    <div className="flex flex-col items-center gap-2">
      <div className={`w-10 h-10 rounded-full flex items-center justify-center ${colors[color]}`}>
        {icon}
      </div>
      <p className="text-xs font-bold text-slate-700">{title}</p>
      <p className="text-xs text-slate-500 leading-relaxed">{desc}</p>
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
