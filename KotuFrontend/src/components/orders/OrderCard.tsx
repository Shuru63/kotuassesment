import Link from "next/link";
import { ArrowRight, CheckCircle2, Clock } from "lucide-react";
import { Order } from "@/types";
import { formatPaise, formatShortDate } from "@/utils/format";

const INELIGIBLE_LABELS: Record<string, string> = {
  NOT_DELIVERED: "Not delivered yet",
  OUTSIDE_RETURN_WINDOW: "15-day window closed",
  FULLY_RETURNED: "All units returned",
};

export function OrderCard({ order }: { order: Order }) {
  const hasEligible = order.lines.some((l) => l.eligible);

  return (
    <article className="flex h-full flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm transition hover:border-slate-300">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#0F2A44] break-words">
              {order.name}
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
              {order.delivered_at ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>Delivered {formatShortDate(order.delivered_at)}</span>
                </>
              ) : (
                <>
                  <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                  <span>In transit (not delivered yet)</span>
                </>
              )}
            </p>
          </div>
          {order.shipping_address && (
            <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
              {order.shipping_address.province_code} · {order.shipping_address.zip}
            </span>
          )}
        </div>

        <ul className="mt-3 space-y-2.5">
          {order.lines.map((line) => (
            <li
              key={line.line_item_id}
              className="rounded-xl bg-slate-50 px-3 py-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 leading-snug break-words">
                    {line.title}
                  </p>
                  <p className="mt-0.5 text-[11px] font-mono text-slate-500 break-all">
                    {line.sku} · Qty {line.quantity}
                  </p>
                </div>
                {typeof line.price_paise === "number" && (
                  <span className="shrink-0 text-xs font-semibold text-slate-800 tabular-nums">
                    {formatPaise(line.price_paise)}
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 tabular-nums">
                  Returnable:{" "}
                  <strong className="text-slate-900">
                    {line.returnable_quantity}
                  </strong>
                </span>
                {line.eligible ? (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    Eligible
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                    {INELIGIBLE_LABELS[line.ineligible_reason || ""] ||
                      line.ineligible_reason}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>

      {hasEligible && (
        <Link
          href={`/orders/${order.order_id}/return`}
          className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1E3A5F] min-h-[44px]"
        >
          <span>Request Return</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}
    </article>
  );
}
