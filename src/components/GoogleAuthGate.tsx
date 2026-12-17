"use client";

import React, { useState } from "react";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import type { AuthUser } from "@/lib/types";

interface GoogleAuthGateProps {
  nextPath: string;
  googleConfigured: boolean;
  devLoginAllowed: boolean;
  authError?: string | null;
  onBack?: () => void;
  onDevLoggedIn?: (user: AuthUser) => void;
}

export default function GoogleAuthGate({
  nextPath,
  googleConfigured,
  devLoginAllowed,
  authError,
  onBack,
  onDevLoggedIn,
}: GoogleAuthGateProps) {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  const handleLocalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setErrorMsg("Please enter your email or name to sign in.");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const payload = trimmed.includes("@")
        ? { email: trimmed, name: trimmed.split("@")[0] }
        : { name: trimmed, email: "" };
      const res = await fetch("/api/auth/dev", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErrorMsg(d.error || "Sign-in failed");
        return;
      }
      const data = (await res.json()) as { user: AuthUser };
      onDevLoggedIn?.(data.user);
    } catch {
      setErrorMsg("Network error while signing in");
    } finally {
      setSubmitting(false);
    }
  };

  const callbackOrigin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  return (
    <div className="w-full max-w-md bg-[#1b1c20] text-white border border-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-400 hover:text-white transition cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to home</span>
        </button>
      )}

      <div className="text-center space-y-1">
        <h2 className="text-lg font-medium text-white">
          Log in to join or start a meeting.
        </h2>
      </div>

      {authError && (
        <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/30 text-xs text-red-200">
          {authError === "google_not_configured"
            ? "Google OAuth credentials are not configured yet on this server."
            : "Google sign-in could not be completed. Please try again."}
        </div>
      )}

      {devLoginAllowed && (
        <form onSubmit={handleLocalLogin} className="space-y-3">
          <input
            type="text"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            aria-label="Email address or name"
            placeholder="name@gmail.com"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#28292e] border border-white/15 text-sm text-white placeholder-gray-400 focus:outline-none focus:border-[#8ab4f8] focus:ring-2 focus:ring-[#8ab4f8]/25 transition"
          />

          {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-[#1a73e8] hover:bg-[#1b66c9] text-white text-sm font-medium shadow-md shadow-[#1a73e8]/20 transition cursor-pointer disabled:opacity-50"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
      )}

      {devLoginAllowed && (
        <div className="flex items-center gap-3 text-xs text-gray-500">
          <div className="h-px flex-1 bg-white/10" />
          <span>OR</span>
          <div className="h-px flex-1 bg-white/10" />
        </div>
      )}

      {googleConfigured ? (
        <a
          href={`/api/auth/google?next=${encodeURIComponent(nextPath)}`}
          className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg bg-[#26282d] hover:bg-[#303339] border border-white/15 text-white font-medium text-sm shadow-sm transition"
        >
          <GoogleMark />
          <span>Sign in with Google</span>
        </a>
      ) : (
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setShowSetupGuide((v) => !v)}
            className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg bg-[#26282d] hover:bg-[#303339] border border-white/15 text-white font-medium text-sm shadow-sm transition cursor-pointer"
          >
            <GoogleMark />
            <span>Sign in with Google</span>
          </button>

          {showSetupGuide && (
            <div className="p-3.5 rounded-xl bg-[#131417] border border-white/10 text-xs text-gray-300 leading-relaxed space-y-1.5">
              <p className="font-medium text-white">
                Add Google OAuth credentials to enable one-tap Google Sign-In:
              </p>
              <ol className="list-decimal list-inside space-y-1 text-gray-400">
                <li>
                  Create an <strong>OAuth 2.0 Web Client ID</strong> in Google Cloud Console.
                </li>
                <li>
                  Add redirect URI:
                  <code className="block mt-1 text-[#8ab4f8] bg-white/5 px-2 py-1 rounded border border-white/10 overflow-x-auto whitespace-nowrap">
                    {callbackOrigin}/api/auth/google/callback
                  </code>
                </li>
                <li>
                  Set <code className="text-gray-200">GOOGLE_CLIENT_ID</code> &amp;{" "}
                  <code className="text-gray-200">GOOGLE_CLIENT_SECRET</code> in Vercel
                  Environment Variables and redeploy.
                </li>
              </ol>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-center gap-1.5 text-[11px] text-gray-400 pt-1">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>Only the meeting creator can admit participants into a call.</span>
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}
