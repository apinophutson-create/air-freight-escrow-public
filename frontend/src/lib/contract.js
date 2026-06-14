import { ethers } from "ethers";

export const CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS || "";
export const TOKEN_ADDRESS    = process.env.NEXT_PUBLIC_TOKEN_ADDRESS || "";
export const SEPOLIA_CHAIN_ID = 11155111;

export const TOKEN_SYMBOL   = "CGX";
export const TOKEN_DECIMALS  = 18;

// ── FreightEscrowV2 ABI (only what the UI needs) ─────────────────────────────
export const ABI = [
  // Write
  "function createShipment(string awbNumber, address forwarderA, string flightNumber, string origin, string destination, string cargoDesc, uint256 amount)",
  "function submitAWB(string awbNumber, bytes32 docHash)",
  "function attestRCF(string awbNumber)",
  "function confirmByForwarderB(string awbNumber)",
  "function raiseDispute(string awbNumber)",
  "function claimTimeout(string awbNumber)",
  "function withdraw()",
  // Read
  "function getShipment(string awbNumber) view returns (tuple(string awbNumber, address forwarderA, address forwarderB, uint256 amount, uint256 platformFee, bytes32 awbDocHash, uint8 status, uint256 createdAt, uint256 awbSubmittedAt, uint256 confirmations, string flightNumber, string origin, string destination, string cargoDescription, bool forwarderARaiseDispute, bool forwarderBRaiseDispute))",
  "function getAllShipments() view returns (string[])",
  "function getShipmentCount() view returns (uint256)",
  "function getAttestation(string awbNumber) view returns (uint256 confirmations, uint256 required)",
  "function pendingWithdrawals(address) view returns (uint256)",
  "function requiredConfirmations() view returns (uint256)",
  "function oracles(address) view returns (bool)",
  "function PLATFORM_FEE_BPS() view returns (uint256)",
  "function totalFeesCollected() view returns (uint256)",
  "function owner() view returns (address)",
  "function withdrawFees()",
  // Events
  "event ShipmentCreated(string indexed awbNumber, address indexed forwarderA, address indexed forwarderB, uint256 amount, string flightNumber, string origin, string destination)",
  "event AWBSubmitted(string indexed awbNumber, bytes32 awbDocHash, address submittedBy)",
  "event RCFAttested(string indexed awbNumber, address indexed oracle, uint256 confirmations, uint256 required)",
  "event RCFConfirmed(string indexed awbNumber)",
  "event PaymentReleased(string indexed awbNumber, address indexed forwarderA, uint256 amount)",
  "event Refunded(string indexed awbNumber, address indexed forwarderB, uint256 amount)",
  "event DisputeRaised(string indexed awbNumber, address raisedBy)",
  "event DisputeResolved(string indexed awbNumber, address winner, uint256 amount)",
  "event Withdrawal(address indexed account, uint256 amount)",
];

// ── ERC-20 (CargoX / CGX) ABI ────────────────────────────────────────────────
export const TOKEN_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function faucet()",
];

export const STATUS_LABELS = {
  0: { label: "รอ AWB",           en: "Pending",       color: "bg-yellow-100 text-yellow-800" },
  1: { label: "ส่ง AWB แล้ว",    en: "AWB Submitted",  color: "bg-blue-100 text-blue-800" },
  2: { label: "ยืนยัน RCF แล้ว", en: "RCF Confirmed",  color: "bg-indigo-100 text-indigo-800" },
  3: { label: "จ่ายเงินแล้ว",    en: "Completed",      color: "bg-green-100 text-green-800" },
  4: { label: "คืนเงินแล้ว",     en: "Refunded",       color: "bg-gray-100 text-gray-700" },
  5: { label: "อยู่ระหว่างพิพาท", en: "Disputed",       color: "bg-red-100 text-red-800" },
};

export async function getProvider() {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("MetaMask not found");
  }
  const provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  return provider;
}

export async function ensureCorrectNetwork(provider) {
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== SEPOLIA_CHAIN_ID) {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0xaa36a7" }], // Sepolia
    });
  }
}

export async function getContract(withSigner = false) {
  const provider = await getProvider();
  await ensureCorrectNetwork(provider);
  if (withSigner) {
    const signer = await provider.getSigner();
    return new ethers.Contract(CONTRACT_ADDRESS, ABI, signer);
  }
  return new ethers.Contract(CONTRACT_ADDRESS, ABI, provider);
}

export async function getTokenContract(withSigner = false) {
  const provider = await getProvider();
  await ensureCorrectNetwork(provider);
  if (withSigner) {
    const signer = await provider.getSigner();
    return new ethers.Contract(TOKEN_ADDRESS, TOKEN_ABI, signer);
  }
  return new ethers.Contract(TOKEN_ADDRESS, TOKEN_ABI, provider);
}

// Read-only contract for event listening — does NOT call eth_requestAccounts
export function getEventContract() {
  if (typeof window === "undefined" || !window.ethereum || !CONTRACT_ADDRESS) return null;
  const provider = new ethers.BrowserProvider(window.ethereum);
  return new ethers.Contract(CONTRACT_ADDRESS, ABI, provider);
}

// ── Token amount helpers (CGX, 18 decimals) ──────────────────────────────────
export function formatToken(amount) {
  if (!amount) return "0";
  const n = parseFloat(ethers.formatUnits(amount, TOKEN_DECIMALS));
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function parseToken(amount) {
  return ethers.parseUnits(String(amount), TOKEN_DECIMALS);
}

export function shortenAddress(addr) {
  if (!addr) return "";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function formatDate(timestamp) {
  if (!timestamp || timestamp === 0n) return "—";
  return new Date(Number(timestamp) * 1000).toLocaleString("th-TH");
}

export function hashDocument(content) {
  return ethers.keccak256(ethers.toUtf8Bytes(content));
}

// Hash the raw bytes of an uploaded file (PDF/image/any) — keccak256 of file content
export async function hashFile(file) {
  const buf = await file.arrayBuffer();
  return ethers.keccak256(new Uint8Array(buf));
}
