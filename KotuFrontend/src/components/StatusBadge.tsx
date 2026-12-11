import { TicketStatus } from "@/lib/types";

const STATUS_STYLES: Record<TicketStatus, { label: string; classes: string }> = {
  LODGED: {
    label: "Lodged",
    classes: "bg-amber-100 text-amber-900 border-amber-200",
  },
  WAREHOUSE_PENDING: {
    label: "Warehouse Review",
    classes: "bg-blue-100 text-blue-900 border-blue-200",
  },
  TO_BE_REFUNDED: {
    label: "Approved for Refund",
    classes: "bg-indigo-100 text-indigo-900 border-indigo-200",
  },
  CLOSED: {
    label: "Refunded & Closed",
    classes: "bg-emerald-100 text-emerald-900 border-emerald-200",
  },
  REJECTED: {
    label: "Rejected",
    classes: "bg-rose-100 text-rose-900 border-rose-200",
  },
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  const style = STATUS_STYLES[status] || {
    label: status,
    classes: "bg-slate-100 text-slate-800 border-slate-200",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.classes}`}
    >
      {style.label}
    </span>
  );
}
