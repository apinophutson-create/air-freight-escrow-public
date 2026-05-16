import { STATUS_LABELS } from "../lib/contract";

export default function StatusBadge({ status }) {
  const info = STATUS_LABELS[status] ?? { label: "Unknown", color: "bg-gray-100 text-gray-500" };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${info.color}`}>
      {info.label}
      <span className="ml-1 opacity-60">({info.en})</span>
    </span>
  );
}
