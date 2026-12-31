/** Recovery helpers contain no session state or secrets. */
export const PRODUCTION_ORIGIN = "https://equipment-reservation-gilt.vercel.app";
export const RESEND_SECONDS = 60;
export const RESET_COOLDOWN_KEY = "equipmentReservation:passwordResetCooldownUntil";

function loopback(url: URL) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

/** Use the configured HTTPS production origin; never redirect a production request to localhost. */
export function resetRedirect(configured: string | undefined, browserOrigin: string): string {
  const current = new URL(browserOrigin);
  const candidate = (() => {
    try { return configured ? new URL(configured.trim()) : null; }
    catch { return null; }
  })();
  if (candidate && !candidate.username && !candidate.password &&
      candidate.protocol === "https:" && !loopback(candidate)) {
    return candidate.origin + "/reset-password";
  }
  if (loopback(current) && ["http:", "https:"].includes(current.protocol)) {
    return current.origin + "/reset-password";
  }
  return PRODUCTION_ORIGIN + "/reset-password";
}

export function secondsRemaining(until: number, now = Date.now()) {
  return Number.isFinite(until) ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

type AuthIssue = { code?: string; message?: string; status?: number };
export function retryAfterSeconds(error: AuthIssue): number | null {
  const message = error.message || "";
  const seconds = /(?:after|in)\s+(\d+)\s+seconds?/i.exec(message);
  if (seconds) return Math.max(1, Number(seconds[1]));
  if (error.status === 429 || /rate_limit|over_email_send_rate_limit/i.test(error.code || "") ||
      /rate limit|too many requests/i.test(message)) return RESEND_SECONDS;
  return null;
}

export function isUnknownEmail(error: AuthIssue) {
  return ["user_not_found", "email_not_found"].includes(error.code || "");
}

export type RecoveryLink =
  | { kind: "hash"; tokenHash: string }
  | { kind: "session"; accessToken: string; refreshToken: string }
  | { kind: "invalid"; reason: "expired" | "missing" | "invalid" };

export function readRecoveryLink(href: string): RecoveryLink {
  const url = new URL(href);
  const query = url.searchParams;
  const hash = new URLSearchParams(url.hash.slice(1));
  for (const p of [query, hash]) {
    if (p.has("error") || p.has("error_code") || p.has("error_description")) {
      const value = [p.get("error"), p.get("error_code"), p.get("error_description")].join(" ");
      return { kind: "invalid", reason: /otp_expired|expired|already.used/i.test(value) ? "expired" : "invalid" };
    }
  }
  for (const p of [hash, query]) {
    const tokenHash = p.get("token_hash");
    if (p.get("type") === "recovery" && tokenHash) return { kind: "hash", tokenHash };
  }
  // Existing Supabase implicit recovery links provide both tokens in the URL fragment.
  // Do not use an ordinary logged-in session or mix parameters from separate locations.
  const accessToken = hash.get("access_token");
  const refreshToken = hash.get("refresh_token");
  if (hash.get("type") === "recovery" && accessToken && refreshToken) {
    return { kind: "session", accessToken, refreshToken };
  }
  const hasCredentials = [query, hash].some(p => ["type", "token_hash", "access_token", "refresh_token", "code"].some(k => p.has(k)));
  return { kind: "invalid", reason: hasCredentials ? "invalid" : "missing" };
}

export function passwordValidation(password: string, confirmation: string): string | null {
  if (password.length < 8) return "Use at least 8 characters for your new password.";
  if (password !== confirmation) return "The passwords do not match.";
  return null;
}
