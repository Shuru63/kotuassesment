import { Truck } from "lucide-react";
import { CourierRatesResponse } from "@/types";
import { formatPaise } from "@/utils/format";

interface CourierRatesPanelProps {
  rates: CourierRatesResponse | null;
  loading: boolean;
  onFetch: () => void;
}

export function CourierRatesPanel({
  rates,
  loading,
  onFetch,
}: CourierRatesPanelProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#0F2A44]">
          Courier Rate Comparison
        </h2>
        <button
          type="button"
          disabled={loading}
          onClick={onFetch}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0F2A44] hover:bg-slate-50 disabled:opacity-50"
        >
          <Truck className="h-3.5 w-3.5" />
          {loading ? "Comparing…" : "Compare Couriers"}
        </button>
      </div>

      {rates && (
        <div className="space-y-2">
          {rates.rates.map((r, idx) => (
            <div
              key={r.courier}
              className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs ${
                idx === 0
                  ? "border-emerald-300 bg-emerald-50"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div>
                <span className="font-bold text-slate-900">{r.courier}</span>
                <span className="ml-2 text-slate-600">ETA {r.eta_days}d</span>
                {idx === 0 && (
                  <span className="ml-2 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Cheapest
                  </span>
                )}
              </div>
              <span className="font-bold text-slate-900">
                {formatPaise(r.rate_paise)}
              </span>
            </div>
          ))}
          {rates.unavailable.map((u) => (
            <div
              key={u.courier}
              className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <span className="font-semibold">{u.courier}</span>
              <span>Unavailable ({u.reason})</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
