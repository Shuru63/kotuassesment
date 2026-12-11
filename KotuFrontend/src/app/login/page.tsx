"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LockKeyhole, Phone, ShieldCheck } from "lucide-react";
import { authService } from "@/services/auth";
import { ApiError } from "@/services/http";
import { setStoredSession } from "@/utils/session";

export default function ParentLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<"PHONE" | "OTP">("PHONE");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      await authService.requestOtp(phone.trim());
      setStep("OTP");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not send OTP. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await authService.verifyOtp(phone.trim(), otp.trim());
      setStoredSession({
        token: res.token,
        mode: "CUSTOMER",
        label: phone.trim(),
      });
      router.push("/orders");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "OTP verification failed."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] flex flex-col justify-between px-4 py-8">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0F2A44] text-amber-400 font-bold text-lg shadow-sm">
            K
          </div>
          <h1 className="text-2xl font-bold text-[#0F2A44] tracking-tight">
            KOTU ReturnDesk
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Parent portal for uniform returns &amp; GST-compliant refunds
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          {step === "PHONE" ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label
                  htmlFor="phone"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Registered Mobile Number
                </label>
                <p className="mt-0.5 text-xs text-slate-500">
                  Enter the Indian phone number used on your KOTU order.
                </p>
                <div className="relative mt-2">
                  <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required
                    placeholder="+91 98765 43210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0F2A44] focus:outline-none focus:ring-2 focus:ring-[#0F2A44]/20"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !phone.trim()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#1E3A5F] disabled:opacity-50 disabled:cursor-not-allowed min-h-[46px]"
              >
                <span>{loading ? "Sending OTP…" : "Send OTP"}</span>
                {!loading && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="otp"
                    className="block text-sm font-semibold text-slate-800"
                  >
                    Enter 6-Digit OTP
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setStep("PHONE");
                      setOtp("");
                      setError(null);
                    }}
                    className="text-xs font-medium text-[#0F2A44] underline"
                  >
                    Change number
                  </button>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Sent to <span className="font-medium text-slate-700">{phone}</span>.
                  In test mode use{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                    123456
                  </code>
                  .
                </p>
                <div className="relative mt-2">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    placeholder="123456"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 py-3 text-base tracking-[0.25em] font-mono text-slate-900 placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:border-[#0F2A44] focus:outline-none focus:ring-2 focus:ring-[#0F2A44]/20"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || otp.trim().length < 4}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#1E3A5F] disabled:opacity-50 disabled:cursor-not-allowed min-h-[46px]"
              >
                <span>{loading ? "Verifying…" : "Verify & Continue"}</span>
                {!loading && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>
          )}
        </div>

        <div className="mt-5 text-center">
          <Link
            href="/staff/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0F2A44]"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>KOTU Staff Portal Sign-in</span>
          </Link>
        </div>
      </div>

      <p className="mt-8 text-center text-[11px] text-slate-400">
        15-day return window from delivery · GST calculated to the paisa
      </p>
    </div>
  );
}
