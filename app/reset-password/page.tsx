"use client";

import { createClient } from "@supabase/supabase-js";
import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { clearAppSessionMarker, getBrowserSupabase } from "@/lib/supabaseClient";
import { passwordValidation, readRecoveryLink, RecoveryLink } from "@/lib/passwordRecovery";

function createRecoveryClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Authentication is not configured.");
  // A recovery link must not overwrite the application's persisted login session.
  return createClient(url, key, {
    auth: {
      storageKey: "equipment-reservation-recovery",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "implicit"
    }
  });
}

export default function ResetPassword() {
  const [link, setLink] = useState<RecoveryLink | null>(null);
  const parsed = useRef<RecoveryLink | null>(null);
  const recoveryClient = useRef<ReturnType<typeof createRecoveryClient> | null>(null);
  const verifiedUser = useRef<string | null>(null);
  const inFlight = useRef(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");
  const [logoutWarning, setLogoutWarning] = useState(false);

  useEffect(() => {
    // Keep the parsed link in memory (including during React Strict Mode's effect replay).
    // Strip credentials from the URL; never store them in localStorage.
    if (!parsed.current) {
      parsed.current = readRecoveryLink(window.location.href);
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    setLink(parsed.current);
  }, []);

  function invalidLink(reason: "expired" | "invalid") {
    parsed.current = { kind: "invalid", reason };
    setLink(parsed.current);
    setPassword("");
    setConfirmation("");
    verifiedUser.current = null;
    recoveryClient.current = null;
    setMessage("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || !link || link.kind === "invalid" || done) return;
    const validation = passwordValidation(password, confirmation);
    if (validation) { setMessage(validation); return; }
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const client = recoveryClient.current ?? (recoveryClient.current = createRecoveryClient());
      if (!verifiedUser.current) {
        // Do not spend a one-time token merely by visiting the page. The user
        // explicitly submits the form first, helping avoid email link scanners.
        const result = link.kind === "hash"
          ? await client.auth.verifyOtp({ token_hash: link.tokenHash, type: "recovery" })
          : await client.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
        if (result.error || !result.data.session || !result.data.user) {
          if (result.error && (result.error.status === 0 || result.error.status === 429 || (result.error.status ?? 0) >= 500)) {
            setMessage("Could not verify your link right now. Try again, or request a new link if needed.");
          } else {
            invalidLink(/expired|otp_expired|invalid|used|refresh.token/i.test(result.error?.message || "") ? "expired" : "invalid");
          }
          return;
        }
        verifiedUser.current = result.data.user.id;
      }

      const { error } = await client.auth.updateUser({ password });
      if (error) {
        if (error.status === 401 || error.code === "session_not_found" || error.code === "otp_expired") {
          invalidLink("expired");
        } else if (error.code === "same_password") {
          setMessage("Choose a password different from your previous password.");
        } else if (error.code === "weak_password" || /password should|password must|password is too/i.test(error.message)) {
          setMessage("The password does not meet your account’s password policy. Choose a stronger password.");
        } else {
          setMessage("Could not update the password. Try again or request a new reset link.");
        }
        return;
      }

      // A real password change is the only point at which we revoke sessions.
      // Do not sign out another account that happens to be logged in on this browser.
      const changedUser = verifiedUser.current;
      setDone(true);
      setPassword("");
      setConfirmation("");
      parsed.current = { kind: "invalid", reason: "missing" };
      setLink(parsed.current);
      try {
        const { error: logoutError } = await client.auth.signOut({ scope: "global" });
        if (logoutError) setLogoutWarning(true);
        const normal = getBrowserSupabase();
        const { data } = await normal.auth.getSession();
        if (data.session?.user.id === changedUser) {
          const { error: localError } = await normal.auth.signOut({ scope: "local" });
          if (localError) setLogoutWarning(true);
          clearAppSessionMarker();
        }
      } catch { setLogoutWarning(true); }
      recoveryClient.current = null;
      verifiedUser.current = null;
    } catch {
      setMessage("Could not complete the reset. Check your connection and try again. If the link no longer works, request a new one.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <section className="header">
        <h1>Choose a new password</h1>
        <p className="subtitle">Your equipment permissions and reservation history will remain unchanged.</p>
      </section>
      <section className="card">
        {done ? (
          <div>
            <p className="success" role="status">Password changed successfully. Sign in with your new password.</p>
            {logoutWarning && <p className="status">Some existing sessions could not be signed out. Please sign out on your other devices.</p>}
            <div className="actions"><Link className="btn primary" href="/login">Back to login</Link></div>
          </div>
        ) : !link ? (
          <p role="status">Checking reset link...</p>
        ) : link.kind === "invalid" ? (
          <div>
            <p className="error" role="alert">{link.reason === "expired" ? "This reset link has expired or has already been used." : link.reason === "missing" ? "Open the latest password reset link from your email. If you refreshed this page, request a new link." : "This reset link is invalid. Request a new one."}</p>
            <div className="actions">
              <Link className="btn" href="/login">Back to login</Link>
              <Link className="btn primary" href="/forgot-password">Request a new link</Link>
            </div>
          </div>
        ) : (
          <form className="grid" onSubmit={submit}>
            <div className="field full">
              <label htmlFor="new-password">New password</label>
              <input id="new-password" type="password" autoComplete="new-password" minLength={8} required disabled={busy} value={password} onChange={e => setPassword(e.target.value)} />
              <small>At least 8 characters.</small>
            </div>
            <div className="field full">
              <label htmlFor="confirm-password">Confirm new password</label>
              <input id="confirm-password" type="password" autoComplete="new-password" minLength={8} required disabled={busy} value={confirmation} onChange={e => setConfirmation(e.target.value)} />
            </div>
            {message && <p className="error full" role="alert">{message}</p>}
            <div className="actions full">
              <Link className="btn" href="/forgot-password">Request a new link</Link>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? "Updating..." : "Update password"}</button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
