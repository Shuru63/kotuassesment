"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  LockKeyhole,
  Phone,
  RotateCcw,
  ShieldCheck,
  Truck,
} from "lucide-react";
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
    <div className="min-h-screen bg-[#FAF8F5] flex flex-col justify-center px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Brand & value proposition: compact on mobile, full hero panel on laptop */}
        <div className="lg:col-span-6 text-center lg:text-left">
          <div className="inline-flex items-center gap-2.5 rounded-2xl bg-[#0F2A44] px-3.5 py-2 text-white shadow-sm">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-400 text-[#0F2A44] font-bold text-sm">
              K
            </span>
            <span className="font-semibold tracking-tight text-sm">
              KOTU Uniforms
            </span>
          </div>

          <h1 className="mt-4 text-2xl sm:text-3xl lg:text-4xl font-bold text-[#0F2A44] tracking-tight">
            KOTU ReturnDesk
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-md mx-auto lg:mx-0">
            Self-serve uniform returns for parents with instant GST refund calculation and live pickup tracking.
          </p>

          <div className="hidden lg:grid mt-7 gap-3.5 text-left">
            {[
              {
                icon: RotateCcw,
                title: "15-Day Easy Uniform Returns",
                desc: "Select individual items & quantities from delivered orders.",
              },
              {
                icon: CheckCircle2,
                title: "Transparent GST Breakdown",
                desc: "Exact CGST/SGST or IGST calculation down to the paisa.",
              },
              {
                icon: Truck,
                title: "Tracked Inspection & Payout",
                desc: "Follow every step from lodge to Razorpay refund.",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white/80 p-3.5"
              >
                <item.icon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-[#0F2A44]">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-600">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* OTP Login Card */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 shadow-sm">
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
                    Enter the 10-digit Indian phone number used on your KOTU order.
                  </p>
                  <div className="relative mt-2.5">
                    <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1E3A5F] disabled:opacity-50 disabled:cursor-not-allowed min-h-[46px]"
                >
                  <span>{loading ? "Sending OTP…" : "Send OTP"}</span>
                  {!loading && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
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
                    Sent to{" "}
                    <span className="font-medium text-slate-700 break-all">
                      {phone}
                    </span>
                    . In test mode use{" "}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                      123456
                    </code>
                    .
                  </p>
                  <div className="relative mt-2.5">
                    <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1E3A5F] disabled:opacity-50 disabled:cursor-not-allowed min-h-[46px]"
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
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/60 hover:text-[#0F2A44] transition"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>KOTU Staff Portal Sign-in</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
