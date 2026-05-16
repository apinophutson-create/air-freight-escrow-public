"use client";
import { useState, useEffect } from "react";
import { ethers } from "ethers";
import { Wallet, AlertCircle, CheckCircle2 } from "lucide-react";
import { SEPOLIA_CHAIN_ID, shortenAddress } from "../lib/contract";

export default function WalletConnect({ onConnected }) {
  const [account, setAccount] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    checkConnection();
    if (window.ethereum) {
      window.ethereum.on("accountsChanged", handleAccountsChanged);
      window.ethereum.on("chainChanged", () => window.location.reload());
    }
    return () => {
      if (window.ethereum) {
        window.ethereum.removeListener("accountsChanged", handleAccountsChanged);
      }
    };
  }, []);

  async function checkConnection() {
    if (!window.ethereum) return;
    try {
      const accounts = await window.ethereum.request({ method: "eth_accounts" });
      if (accounts.length > 0) {
        const provider = new ethers.BrowserProvider(window.ethereum);
        const network = await provider.getNetwork();
        setAccount(accounts[0]);
        setChainId(Number(network.chainId));
        onConnected?.(accounts[0]);
      }
    } catch {}
  }

  function handleAccountsChanged(accounts) {
    if (accounts.length === 0) {
      setAccount(null);
      onConnected?.(null);
    } else {
      setAccount(accounts[0]);
      onConnected?.(accounts[0]);
    }
  }

  async function connect() {
    setError("");
    if (!window.ethereum) {
      setError("ไม่พบ MetaMask — กรุณาติดตั้งก่อน");
      return;
    }
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      await provider.send("eth_requestAccounts", []);
      const signer = await provider.getSigner();
      const addr = await signer.getAddress();
      const network = await provider.getNetwork();

      if (Number(network.chainId) !== SEPOLIA_CHAIN_ID) {
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: "0xaa36a7" }],
        });
      }
      setAccount(addr);
      setChainId(SEPOLIA_CHAIN_ID);
      onConnected?.(addr);
    } catch (err) {
      setError(err.message || "การเชื่อมต่อล้มเหลว");
    }
  }

  const isCorrectChain = chainId === SEPOLIA_CHAIN_ID;

  return (
    <div className="flex items-center gap-3">
      {account ? (
        <div className="flex items-center gap-2">
          {isCorrectChain ? (
            <CheckCircle2 size={16} className="text-green-500" />
          ) : (
            <AlertCircle size={16} className="text-red-500" />
          )}
          <span className="text-sm font-mono bg-slate-100 px-3 py-1.5 rounded-full border">
            {shortenAddress(account)}
          </span>
          {!isCorrectChain && (
            <span className="text-xs text-red-600 font-medium">
              กรุณาสลับไป Sepolia
            </span>
          )}
        </div>
      ) : (
        <button onClick={connect} className="btn-primary">
          <Wallet size={16} />
          เชื่อมต่อ MetaMask
        </button>
      )}
      {error && (
        <span className="text-xs text-red-600 flex items-center gap-1">
          <AlertCircle size={12} />
          {error}
        </span>
      )}
    </div>
  );
}
