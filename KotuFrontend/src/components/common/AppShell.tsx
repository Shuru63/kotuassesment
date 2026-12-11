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
  wide?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  title,
  subtitle,
  mode,
  badge,
  wide = false,
  children,
}: AppShellProps) {
  const router = useRouter();

  const handleLogout = () => {
    clearStoredSession();
    router.push(mode === "STAFF" ? "/staff/login" : "/login");
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 bg-[#0F2A44] text-white shadow-sm">
        <div
          className={`mx-auto flex items-center justify-between px-4 py-3 ${
            wide ? "max-w-5xl" : "max-w-lg"
          }`}
        >
          <Link
            href={mode === "STAFF" ? "/staff/tickets" : "/orders"}
            className="flex items-center gap-2 min-w-0"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-[#0F2A44] font-bold text-sm">
              {mode === "STAFF" ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <PackageCheck className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-semibold tracking-tight text-base truncate">
                  KOTU ReturnDesk
                </span>
                {badge && (
                  <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-200">
                    {badge}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                {mode === "STAFF" ? "Operations Console" : "Parent Return Portal"}
              </p>
            </div>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 active:bg-white/15 min-h-[40px]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main
        className={`flex-1 w-full mx-auto px-4 py-5 ${
          wide ? "max-w-5xl" : "max-w-lg"
        }`}
      >
        {(title || subtitle) && (
          <div className="mb-4">
            {title && (
              <h1 className="text-xl font-bold text-[#0F2A44] tracking-tight">
                {title}
              </h1>
            )}
            {subtitle && (
              <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
            )}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
