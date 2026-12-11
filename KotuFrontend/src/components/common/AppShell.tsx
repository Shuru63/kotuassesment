"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, PackageCheck, ShieldCheck } from "lucide-react";
import { clearStoredSession } from "@/utils/session";

interface AppShellProps {
  title?: string;
  subtitle?: string;
  mode: "CUSTOMER" | "STAFF";
  badge?: string;
  userLabel?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({
  title,
  subtitle,
  mode,
  badge,
  userLabel,
  action,
  children,
}: AppShellProps) {
  const router = useRouter();

  const handleLogout = () => {
    clearStoredSession();
    router.push(mode === "STAFF" ? "/staff/login" : "/login");
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5]">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0F2A44] text-white shadow-sm">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <Link
            href={mode === "STAFF" ? "/staff/tickets" : "/orders"}
            className="flex items-center gap-2.5 min-w-0 flex-1"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-[#0F2A44] shadow-sm">
              {mode === "STAFF" ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <PackageCheck className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-sm sm:text-base truncate">
                  KOTU ReturnDesk
                </span>
                {badge && (
                  <span className="shrink-0 rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-200">
                    {badge}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                {userLabel
                  ? userLabel
                  : mode === "STAFF"
                    ? "Operations Console"
                    : "Parent Return Portal"}
              </p>
            </div>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 min-h-[40px]"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xs:inline sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7">
        {(title || subtitle || action) && (
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              {title && (
                <h1 className="text-xl sm:text-2xl font-bold text-[#0F2A44] tracking-tight break-words">
                  {title}
                </h1>
              )}
              {subtitle && (
                <p className="mt-1 text-xs sm:text-sm text-slate-600">
                  {subtitle}
                </p>
              )}
            </div>
            {action && <div className="shrink-0">{action}</div>}
          </div>
        )}
        {children}
      </main>

      <footer className="border-t border-slate-200/80 bg-white/60 py-4 text-center text-[11px] text-slate-500 px-4">
        KOTU Uniforms · 15-day return window from delivery · GST computed to the paisa
      </footer>
    </div>
  );
}
