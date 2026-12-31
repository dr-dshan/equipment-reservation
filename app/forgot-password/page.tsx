"use client";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabaseClient";
import { isUnknownEmail, RESEND_SECONDS, RESET_COOLDOWN_KEY, resetRedirect, retryAfterSeconds, secondsRemaining } from "@/lib/passwordRecovery";

const SENT_MESSAGE = "If an account exists for this email, a reset link will arrive shortly. Check your inbox and spam folder. Use the most recent link.";

function savedDeadline() {
  try { return Number(window.localStorage.getItem(RESET_COOLDOWN_KEY) || 0) || 0; }
  catch { return 0; }
}

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const inFlight = useRef(false);
  const deadline = useRef(0);

  useEffect(() => {
    const tick = () => {
      deadline.current = Math.max(deadline.current, savedDeadline());
      setRemaining(secondsRemaining(deadline.current));
    };
    tick();
    setReady(true);
    const timer = window.setInterval(tick, 250);
    window.addEventListener("storage", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", tick);
    };
  }, []);

  function cooldown(seconds: number) {
    deadline.current = Date.now() + seconds * 1000;
    try { window.localStorage.setItem(RESET_COOLDOWN_KEY, String(deadline.current)); } catch { /* tab-local fallback */ }
    setRemaining(seconds);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || secondsRemaining(Math.max(deadline.current, savedDeadline())) > 0) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const redirectTo = resetRedirect(process.env.NEXT_PUBLIC_SITE_URL, window.location.origin);
      const { error } = await getBrowserSupabase().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo });
      if (!error || isUnknownEmail(error)) {
        cooldown(RESEND_SECONDS);
        setFeedback({ text: SENT_MESSAGE, error: false });
      } else {
        const delay = retryAfterSeconds(error);
        if (delay !== null) {
          cooldown(delay);
          setFeedback({ text: "Please wait before requesting another email. If you already requested one, check your inbox and spam folder.", error: false });
        } else {
          setFeedback({ text: "Could not request a reset right now. Please try again later.", error: true });
        }
      }
    } catch {
      setFeedback({ text: "Could not connect. Check your connection and try again.", error: true });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <section className="header">
        <h1>Reset password</h1>
        <p className="subtitle">Enter the email address used for your account. No administrator approval is required.</p>
      </section>
      <section className="card">
        <form onSubmit={submit} className="grid">
          <div className="field full">
            <label htmlFor="recovery-email">Email</label>
            <input id="recovery-email" type="email" autoComplete="email" required disabled={busy} value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          {feedback && <p className={"full " + (feedback.error ? "error" : "success")} role="status">{feedback.text}</p>}
          <div className="actions full">
            <Link className="btn" href="/login">Back to login</Link>
            <button className="btn primary" disabled={!ready || busy || remaining > 0} type="submit">
              {busy ? "Sending..." : remaining > 0 ? `Resend email (${remaining}s)` : "Send reset link"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
