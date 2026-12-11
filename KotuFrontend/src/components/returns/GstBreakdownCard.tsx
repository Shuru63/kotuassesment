import { RefundLine } from "@/types";
import { formatPaise } from "@/utils/format";

interface GstBreakdownCardProps {
  totalPaise: number;
  lines: RefundLine[];
  lineTitles?: Record<number, string>;
  heading?: string;
}

export function GstBreakdownCard({
  totalPaise,
  lines,
  lineTitles,
  heading = "Refund & GST Breakdown",
}: GstBreakdownCardProps) {
  const totalTaxable = lines.reduce((sum, l) => sum + l.taxable_paise, 0);
  const totalCgst = lines.reduce((sum, l) => sum + l.cgst_paise, 0);
  const totalSgst = lines.reduce((sum, l) => sum + l.sgst_paise, 0);
  const totalIgst = lines.reduce((sum, l) => sum + l.igst_paise, 0);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
        <h3 className="text-sm font-semibold text-[#0F2A44]">{heading}</h3>
        <span className="text-base sm:text-lg font-bold text-emerald-700 tabular-nums">
          {formatPaise(totalPaise)}
        </span>
      </div>

      <div className="mt-3 space-y-2.5">
        {lines.map((line) => (
          <div
            key={line.line_item_id}
            className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-700"
          >
            <div className="flex items-start justify-between gap-2 font-medium text-slate-900">
              <span className="min-w-0 break-words">
                {lineTitles?.[line.line_item_id] || `Item #${line.line_item_id}`} ×{" "}
                {line.quantity}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">
                {formatPaise(line.amount_paise)}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
              <span>GST {line.gst_rate}%</span>
              <span>Taxable {formatPaise(line.taxable_paise)}</span>
              {line.igst_paise > 0 ? (
                <span>IGST {formatPaise(line.igst_paise)}</span>
              ) : (
                <>
                  <span>CGST {formatPaise(line.cgst_paise)}</span>
                  <span>SGST {formatPaise(line.sgst_paise)}</span>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <dl className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600 tabular-nums">
        <div className="flex justify-between gap-2">
          <dt>Taxable Value</dt>
          <dd className="font-medium text-slate-900">{formatPaise(totalTaxable)}</dd>
        </div>
        {totalIgst > 0 ? (
          <div className="flex justify-between gap-2">
            <dt>IGST (Inter-state)</dt>
            <dd className="font-medium text-slate-900">{formatPaise(totalIgst)}</dd>
          </div>
        ) : (
          <>
            <div className="flex justify-between gap-2">
              <dt>CGST (Haryana intra-state)</dt>
              <dd className="font-medium text-slate-900">{formatPaise(totalCgst)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>SGST (Haryana intra-state)</dt>
              <dd className="font-medium text-slate-900">{formatPaise(totalSgst)}</dd>
            </div>
          </>
        )}
        <div className="flex justify-between gap-2 border-t border-slate-100 pt-2 text-sm font-bold text-[#0F2A44]">
          <dt>Total Refund (incl. GST)</dt>
          <dd>{formatPaise(totalPaise)}</dd>
        </div>
      </dl>
    </div>
  );
}
