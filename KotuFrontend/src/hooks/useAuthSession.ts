"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthSession } from "@/types";
import { getStoredSession } from "@/utils/session";

export function useAuthSession(requiredMode: "CUSTOMER" | "STAFF") {
  const router = useRouter();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const current = getStoredSession();
    if (!current || current.mode !== requiredMode) {
      router.replace(requiredMode === "STAFF" ? "/staff/login" : "/login");
    } else {
      setSession(current);
    }
    setChecked(true);
  }, [requiredMode, router]);

  return { session, checked };
}
