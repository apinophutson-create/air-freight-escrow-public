"use client";
import { useState } from "react";
import Link from "next/link";
import { Plane, Radio, BookOpen } from "lucide-react";
import WalletConnect from "../components/WalletConnect";
import CreateShipmentForm from "../components/CreateShipmentForm";
import ShipmentList from "../components/ShipmentList";
import VaultDashboard from "../components/VaultDashboard";
import { CONTRACT_ADDRESS } from "../lib/contract";

export default function Home() {
  const [account, setAccount] = useState(null);
  const [tab, setTab] = useState("list");
  const [refreshKey, setRefreshKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all"); // all | pending | completed

  function bump() { setRefreshKey((k) => k + 1); }                 // re-fetch dashboard + list together
  function refresh() { bump(); setTab("list"); }
  function selectStatus(s) {
    setStatusFilter((cur) => (cur === s ? "all" : s)); // toggle
    setTab("list");
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-slate-50 to-blue-50">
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
            <Link href="/manual" target="_blank" rel="noreferrer" className="btn-secondary text-sm">
              <BookOpen size={14} /> คู่มือ
            </Link>
            <Link href="/oracle" target="_blank" rel="noreferrer" className="btn-secondary text-sm hidden sm:flex">
              <Radio size={14} /> Oracle Panel
            </Link>
            <WalletConnect onConnected={setAccount} />
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-6 space-y-6">

        {/* Vault overview (aggregate totals; clickable Pending/Completed) */}
        <VaultDashboard statusFilter={statusFilter} onSelectStatus={selectStatus} refreshKey={refreshKey} />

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
          <ShipmentList
            currentAccount={account}
            statusFilter={statusFilter}
            onClearStatus={() => setStatusFilter("all")}
            refreshKey={refreshKey}
            onRefresh={bump}
          />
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
