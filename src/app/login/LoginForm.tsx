"use client";

import { useState, useActionState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Loader2,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  ShieldAlert,
  ShieldCheck,
  KeyRound,
  X,
} from "lucide-react";
import {
  authenticate,
  verifyLoginOtp,
  requestPasswordResetLink,
  type AuthState,
} from "./actions";

type Mode = "signin" | "forgot";

const FAIL_KEY = "ax-login-fails";
const MAX_FAILS_BEFORE_HINT = 3;
const LOGIN_OTP_RESEND_SECONDS = 60;
// Form-filling browser extensions can add attributes such as `fdprocessedid`
// before hydration. Suppress that external mismatch on the initial controls.
// Security note: this counter is UI-ONLY (reveals the Forgot Password
// prompt after 3 failed attempts). localStorage is not a security boundary —
// it can be cleared — so actual brute-force protection comes server-side
// from Supabase Auth rate limits (sign_in_sign_ups / token_verifications per
// IP in supabase/config.toml) plus generic "Invalid email or password."
// errors. Deliberately NO per-account lockout: a lockout table would let an
// attacker deny service to other sellers by failing their logins on purpose.

function SubmitButton({
  label,
  pending,
  pendingLabel = "Authenticating...",
}: {
  label: string;
  pending: boolean;
  pendingLabel?: string;
}) {
  return (
    <button
      suppressHydrationWarning
      type="submit"
      disabled={pending}
      className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-[#E81B75] hover:bg-[#CB1664] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-lg shadow-pink-950/30 transition-colors cursor-pointer select-none"
    >
      {pending ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{pendingLabel}</span>
        </>
      ) : (
        <>
          <span>{label}</span>
          <ArrowRight className="w-4 h-4 text-white/70" />
        </>
      )}
    </button>
  );
}

function StateAlert({ state }: { state: AuthState }) {
  return (
    <>
      {state.error && (
        <div className="text-[13px] text-rose-100 bg-rose-500/15 border border-rose-300/25 rounded-xl p-3 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
          <span>{state.error}</span>
        </div>
      )}
      {state.message && (
        <div className="text-[13px] text-emerald-100 bg-emerald-500/15 border border-emerald-300/25 rounded-xl p-3 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
          <span>{state.message}</span>
        </div>
      )}
    </>
  );
}

function OtpCooldown({ seconds }: { seconds: number }) {
  if (seconds <= 0) return null;

  const progress = Math.min(100, (seconds / LOGIN_OTP_RESEND_SECONDS) * 100);

  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-1.5 rounded-xl border border-pink-300/20 bg-pink-500/10 px-3 py-2.5"
    >
      <div className="flex items-center justify-between gap-3 text-xs text-white/65">
        <span>Resend available in</span>
        <span className="font-mono font-semibold tabular-nums text-pink-200">{seconds}s</span>
      </div>
      <div
        role="progressbar"
        aria-label={`Resend code available in ${seconds} seconds`}
        aria-valuemin={0}
        aria-valuemax={LOGIN_OTP_RESEND_SECONDS}
        aria-valuenow={seconds}
        className="h-1.5 overflow-hidden rounded-full bg-white/10"
      >
        <div
          className="h-full rounded-full bg-pink-400 transition-[width] duration-1000 ease-linear"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}

interface FormStyling {
  inputCls: string;
  labelCls: string;
}

// ---------------------------------------------------------------------------
// Sign in (+ failed-attempt tracking → forgot-password prompt after 3 fails)
// ---------------------------------------------------------------------------

function SignInForm({
  showPw,
  onTogglePw,
  styling,
  onForgot,
}: { styling: FormStyling } & {
  showPw: boolean;
  onTogglePw: () => void;
  onForgot: () => void;
}) {
  const { inputCls, labelCls } = styling;
  const [state, formAction, pending] = useActionState<AuthState, FormData>(authenticate, {});
  const [verifyState, verifyAction, verifyPending] = useActionState<AuthState, FormData>(verifyLoginOtp, {});
  const [resendState, resendAction, resendPending] = useActionState<AuthState, FormData>(authenticate, {});
  const [step, setStep] = useState<"credentials" | "otp">("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [portalReady, setPortalReady] = useState(false);
  const [fails, setFails] = useState(0);
  const [otpToken, setOtpToken] = useState("");
  const verifyFormRef = useRef<HTMLFormElement>(null);
  const submittedOtpRef = useRef<string | null>(null);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    try {
      setFails(Number(window.localStorage.getItem(FAIL_KEY) ?? 0) || 0);
    } catch {
      setFails(0);
    }
  }, []);

  useEffect(() => {
    const error = state.error;
    if (!error) return;
    setFails((prev) => {
      const next = prev + 1;
      try {
        window.localStorage.setItem(FAIL_KEY, String(next));
      } catch {
        /* offline-safe */
      }
      return next;
    });
  }, [state.error]);

  useEffect(() => {
    if (state.message) {
      setStep("otp");
      setResendSeconds(LOGIN_OTP_RESEND_SECONDS);
    }
  }, [state]);

  useEffect(() => {
    if (step !== "otp" || resendSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setResendSeconds((remaining) => Math.max(0, remaining - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [step, resendSeconds]);

  useEffect(() => {
    if (otpToken.length < 6) {
      submittedOtpRef.current = null;
      return;
    }
    if (verifyPending || submittedOtpRef.current === otpToken) return;

    submittedOtpRef.current = otpToken;
    verifyFormRef.current?.requestSubmit();
  }, [otpToken, verifyPending]);

  useEffect(() => {
    if (step !== "otp") return;

    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setStep("credentials");
        setPassword("");
        setResendSeconds(0);
        setOtpToken("");
      }
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [step]);

  function closeOtpModal() {
    setStep("credentials");
    setPassword("");
    setResendSeconds(0);
    setOtpToken("");
  }

  return (
    <>
      <form action={formAction} className="mt-5 space-y-4">
        <div>
          <label className={labelCls}>Email</label>
          <div className="relative">
            <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40" />
            <input
              suppressHydrationWarning
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputCls}
              placeholder="you@company.com"
            />
          </div>
        </div>

        <div>
          <label className={labelCls}>Password</label>
          <div className="relative">
            <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40" />
            <input
              suppressHydrationWarning
              name="password"
              type={showPw ? "text" : "password"}
              required
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={`${inputCls} pr-10`}
              placeholder="••••••••"
            />
            <button
              suppressHydrationWarning
              type="button"
              onClick={onTogglePw}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-white/40 hover:text-white transition cursor-pointer"
              aria-label={showPw ? "Hide password" : "Show password"}
            >
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-0.5">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-white/70">
            <input
              type="checkbox"
              name="rememberMe"
              value="on"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
              className="h-4 w-4 rounded border-white/30 bg-white/10 text-pink-500 accent-pink-500 focus:ring-2 focus:ring-pink-500/40"
            />
            <span>
              <span className="font-semibold text-white">Remember Me</span>
              <span className="ml-1 text-white/50">(24 hours)</span>
            </span>
          </label>
          <button
            suppressHydrationWarning
            type="button"
            onClick={onForgot}
            className="text-[13px] font-semibold text-pink-300 hover:text-pink-200 hover:underline transition cursor-pointer"
          >
            Forgot Password?
          </button>
        </div>

        {step !== "otp" && <StateAlert state={state} />}

        {fails >= MAX_FAILS_BEFORE_HINT && (
          <div className="rounded-xl border border-amber-300/40 bg-amber-500/15 p-3 flex items-start gap-2">
            <KeyRound className="w-4 h-4 text-amber-200 shrink-0 mt-0.5" />
            <p className="text-[13px] text-amber-100">
              Forgot your password?{" "}
              <button
                type="button"
                onClick={onForgot}
                className="font-bold underline hover:text-white transition cursor-pointer"
              >
                Reset it here
              </button>{" "}
              with a code sent to your email.
            </p>
          </div>
        )}

        <div className="pt-1">
          <SubmitButton label="Continue" pending={pending} pendingLabel="Sending code..." />
        </div>
      </form>
      {step === "otp" && portalReady
        ? createPortal(
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="login-otp-title"
                aria-describedby="login-otp-description"
                className="relative w-full max-w-md rounded-2xl border border-white/15 bg-slate-950 p-5 shadow-2xl shadow-black/50 sm:p-6"
              >
                <button
                  type="button"
                  onClick={closeOtpModal}
                  aria-label="Close verification dialog"
                  className="absolute right-3 top-3 rounded-lg p-2 text-white/50 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>

                <div className="mb-5 pr-8">
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-pink-500/15 text-pink-300">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <h3 id="login-otp-title" className="text-lg font-semibold text-white">
                    Enter your sign-in code
                  </h3>
                  <p id="login-otp-description" className="mt-1 text-sm leading-5 text-white/65">
                    We sent a 6-digit code to <span className="font-semibold text-white">{email}</span>. It expires in 10 minutes.
                  </p>
                </div>

                <form ref={verifyFormRef} action={verifyAction} className="space-y-3">
                  <input type="hidden" name="email" value={email} />
                  <input type="hidden" name="password" value={password} />
                  <input type="hidden" name="rememberMe" value={rememberMe ? "on" : "off"} />
                  <div>
                    <label htmlFor="login-otp-token" className={labelCls}>Verification code</label>
                    <input
                      id="login-otp-token"
                      name="token"
                      value={otpToken}
                      onChange={(event) => setOtpToken(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      required
                      autoFocus
                      disabled={verifyPending}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      pattern="[0-9]{6}"
                      aria-describedby="login-otp-status"
                      className="w-full h-12 bg-white/10 border border-white/15 rounded-xl px-3.5 text-base font-mono tracking-[0.45em] text-white placeholder:text-white/35 focus:outline-none focus:border-pink-300/60 focus:ring-2 focus:ring-pink-500/30 transition text-center"
                      placeholder="••••••"
                    />
                  </div>
                  <StateAlert state={verifyState} />
                  <p id="login-otp-status" aria-live="polite" className="min-h-5 text-center text-xs text-white/55">
                    {verifyPending ? "Verifying code..." : "The code will be checked automatically when all 6 digits are entered."}
                  </p>
                </form>

                <form
                  action={resendAction}
                  onSubmit={() => setResendSeconds(LOGIN_OTP_RESEND_SECONDS)}
                  className="mt-4 space-y-3"
                >
                  <input type="hidden" name="email" value={email} />
                  <input type="hidden" name="password" value={password} />
                  <StateAlert state={resendState} />
                  <OtpCooldown seconds={resendSeconds} />
                  <button
                    type="submit"
                    disabled={verifyPending || resendPending || resendSeconds > 0}
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {verifyPending
                      ? "Authorizing..."
                      : resendPending
                      ? "Sending code..."
                      : resendSeconds > 0
                        ? `Resend code in ${resendSeconds}s`
                        : "Resend code"}
                  </button>
                </form>
              </section>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Forgot password (email → OTP → new strong password)
// ---------------------------------------------------------------------------

function ForgotPasswordForm({ styling, onBack }: { styling: FormStyling } & { onBack: () => void }) {
  const { inputCls, labelCls } = styling;
  const [email, setEmail] = useState("");
  const [state, formAction, pending] = useActionState<AuthState, FormData>(
    requestPasswordResetLink,
    {},
  );

  return (
    <div className="mt-5 space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-white/60 hover:text-white transition cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
      </button>

      <form action={formAction} className="space-y-3">
        <div>
          <label className={labelCls}>Registered email</label>
          <div className="relative">
            <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40" />
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputCls}
              placeholder="you@company.com"
            />
          </div>
        </div>

        {state.error && (
          <div className="text-[13px] text-rose-100 bg-rose-500/15 border border-rose-300/25 rounded-xl p-3 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <span>{state.error}</span>
          </div>
        )}
        {state.message && (
          <div className="text-[13px] text-emerald-100 bg-emerald-500/15 border border-emerald-300/25 rounded-xl p-3 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            <span>{state.message}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={pending}
          className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-white/15 hover:bg-white/20 disabled:opacity-60 text-white text-sm font-semibold border border-white/20 transition cursor-pointer"
        >
          {pending ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Sending link...
            </>
          ) : (
            "Send reset password link"
          )}
        </button>
      </form>

      <p className="rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-[12px] leading-5 text-white/65">
        Check Gmail and spam for the reset email. When you click the link,
        the page for your new password and password confirmation will open.
      </p>
    </div>
  );
}

export default function LoginForm({ compact = false }: { compact?: boolean }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [showPw, setShowPw] = useState(false);

  const inputCls =
    "w-full h-11 bg-white/10 border border-white/15 rounded-xl pl-10 pr-3.5 text-sm font-medium text-white placeholder:text-white/35 focus:outline-none focus:border-pink-300/60 focus:ring-2 focus:ring-pink-500/30 transition shadow-none";
  const labelCls = "block text-[13px] font-medium text-white/75 mb-1.5";
  const styling = { inputCls, labelCls };

  return (
    <div className="w-full rounded-2xl border border-white/20 bg-slate-950/95 backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.15)] overflow-hidden">
      {/* Top glass highlight */}
      <div className="h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />

      <div className={compact ? "p-5" : "p-6 sm:p-7"}>
        {/* Brand Header */}
        <div className="text-center">
          <div className="mx-auto flex justify-center items-center gap-2 mb-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/airship-pink-mark.png"
              alt="Airship Express"
              width={32}
              height={20}
              className="w-8 h-5 object-contain"
            />
            <div className="text-left leading-none">
              <div className="flex items-baseline gap-1">
                <span className="text-[15px] font-bold tracking-tight text-white">
                  AIRSHIP
                </span>
                <span className="text-[11px] font-bold tracking-tight text-pink-300">
                  EXPRESS
                </span>
              </div>
            </div>
          </div>

          <h2 className="text-[20px] font-semibold text-white tracking-tight leading-tight">
            {mode === "forgot" ? "Reset password" : "Welcome back"}
          </h2>
          <p className="mt-1 text-[13px] font-normal text-white/60">
            {mode === "forgot"
                ? "Verify your email, then choose a new password."
                : "Sign in to continue to your hub."}
          </p>
        </div>

        {/* Key remount clears stale errors when switching modes */}
        {mode === "forgot" ? (
          <ForgotPasswordForm key="forgot" styling={styling} onBack={() => setMode("signin")} />
        ) : (
          <SignInForm
            key="signin"
            styling={styling}
            showPw={showPw}
            onTogglePw={() => setShowPw((v) => !v)}
            onForgot={() => setMode("forgot")}
          />
        )}
      </div>
    </div>
  );
}

