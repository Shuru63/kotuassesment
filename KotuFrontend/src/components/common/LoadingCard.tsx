export function LoadingCard({ count = 2 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="h-32 rounded-2xl border border-slate-200 bg-white p-4 animate-pulse"
        >
          <div className="h-4 w-32 rounded bg-slate-200" />
          <div className="mt-3 h-3 w-48 rounded bg-slate-100" />
          <div className="mt-5 h-9 w-full rounded-xl bg-slate-100" />
        </div>
      ))}
    </div>
  );
}
