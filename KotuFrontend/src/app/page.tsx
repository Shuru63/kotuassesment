"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getStoredSession } from "@/utils/session";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const session = getStoredSession();
    if (!session) {
      router.replace("/login");
    } else if (session.mode === "STAFF") {
      router.replace("/staff/tickets");
    } else {
      router.replace("/orders");
    }
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#FAF8F5] px-4">
      <div className="text-sm text-slate-500 animate-pulse">
        Loading KOTU ReturnDesk…
      </div>
    </div>
  );
}
