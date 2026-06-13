"use client";
import { useEffect, useState } from "react";
import { ethers } from "ethers";
import { Package, TrendingUp, Shield } from "lucide-react";
import { getContract, formatToken } from "../lib/contract";

export default function StatsBar() {
  const [stats, setStats] = useState({ count: 0, fees: "0" });

  useEffect(() => {
    async function load() {
      try {
        const contract = await getContract(false);
        const [count, fees] = await Promise.all([
          contract.getShipmentCount(),
          contract.totalFeesCollected ? contract.totalFeesCollected() : 0n,
        ]);
        setStats({
          count: Number(count),
          fees: formatToken(fees),
        });
      } catch {}
    }
    load();
  }, []);

  return (
    <div className="grid grid-cols-3 gap-4 mb-6">
      <Stat icon={<Package size={18} className="text-blue-500" />} value={stats.count} label="รายการทั้งหมด" />
      <Stat icon={<Shield size={18} className="text-green-500" />} value="Sepolia" label="Blockchain" />
      <Stat icon={<TrendingUp size={18} className="text-purple-500" />} value="0.5%" label="Platform Fee" />
    </div>
  );
}

function Stat({ icon, value, label }) {
  return (
    <div className="card p-4 flex items-center gap-3">
      <div className="p-2 bg-slate-50 rounded-lg">{icon}</div>
      <div>
        <p className="text-lg font-bold text-slate-800">{value}</p>
        <p className="text-xs text-slate-500">{label}</p>
      </div>
    </div>
  );
}
