"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { formatRef, loadBooks, loadPassage } from "@/lib/faith/bible";
import { wordFor } from "@/lib/faith/daily";
import {
  isObfuscatedExistingUser,
  mapAuthError,
  MIN_PASSWORD_LENGTH,
  validateAuthForm,
  type AuthMode,
} from "@/lib/auth-errors";
import "./login.css";

interface Props {
  /** Optional — only the gate login passes it. The native `/app` launcher omits
   *  it so the secret slug never reaches the client. Currently unused in render. */
  slug?: string;
  redirectTo: string;
}

const EMAIL_KEY = "lifeos-login-email";

export default function GateLoginClient({ redirectTo }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [shake, setShake] = useState(false);
  const [verse, setVerse] = useState<{ text: string; ref: string } | null>(null);
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(EMAIL_KEY);
      if (saved) setEmail(saved);
      const t = localStorage.getItem("admin-theme");
      if (t === "light" || t === "dark") setTheme(t);
    } catch { /* storage blocked: start blank */ }

    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("mode") === "signup") setMode("signup");
      if (params.get("auth_error") === "confirm_failed") {
        setError("That confirmation link has expired or was already used. Sign in or request a new one.");
      }
    } catch { /* ignore URL parse issues */ }

    // Today's Word, so the first thing you read is Scripture, not a form.
    const word = wordFor(new Date());
    Promise.all([loadBooks(), loadPassage("kjv", word.ref)])
      .then(([books, v]) => setVerse({ text: v.map(([, t]) => t).join(" "), ref: formatRef(word.ref, books) }))
      .catch(() => {});
  }, []);

  function triggerShake() {
    setShake(true);
    setTimeout(() => setShake(false), 600);
  }

  function switchMode(next: AuthMode) {
    if (loading || next === mode) return;
    setMode(next);
    setError("");
    setInfo("");
    setConfirmPassword("");
  }

  async function handleResend() {
    if (!pendingConfirmEmail || resending) return;
    setResending(true);
    setError("");
    try {
      const supabase = createClient();
      const emailRedirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`;
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: pendingConfirmEmail,
        options: { emailRedirectTo },
      });
      if (resendError) {
        setError(mapAuthError("signup", resendError));
      } else {
        setInfo(`A fresh confirmation link was sent to ${pendingConfirmEmail}.`);
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setResending(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setShake(false);

    const validationError = validateAuthForm({
      mode,
      email,
      password,
      confirmPassword: mode === "signup" ? confirmPassword : undefined,
    });
    if (validationError) {
      setError(validationError);
      triggerShake();
      return;
    }

    const cleanEmail = email.trim();
    const cleanName = name.trim();
    setLoading(true);

    try {
      const supabase = createClient();

      if (mode === "signup") {
        const emailRedirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`;
        const { data, error: authError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo,
            data: cleanName
              ? { display_name: cleanName, full_name: cleanName }
              : undefined,
          },
        });

        if (authError) {
          setError(mapAuthError("signup", authError));
          triggerShake();
          return;
        }

        if (isObfuscatedExistingUser(data)) {
          setError("There's already an account with that email. Sign in instead.");
          triggerShake();
          return;
        }

        try { localStorage.setItem(EMAIL_KEY, cleanEmail); } catch {}

        // If email confirmation is enabled in Supabase, no session is returned yet.
        if (!data.session) {
          setMode("signin");
          setPassword("");
          setConfirmPassword("");
          setPendingConfirmEmail(cleanEmail);
          setInfo(`Check ${cleanEmail} for a link to confirm your account, then sign in here.`);
          return;
        }

        router.push(redirectTo);
        router.refresh();
        return;
      }

      const { error: authError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (authError) {
        setError(mapAuthError("signin", authError));
        if (authError.code === "email_not_confirmed" || authError.message?.toLowerCase().includes("email not confirmed")) {
          setPendingConfirmEmail(cleanEmail);
        }
        triggerShake();
        return;
      }

      try { localStorage.setItem(EMAIL_KEY, cleanEmail); } catch {}
      setPendingConfirmEmail(null);
      router.push(redirectTo);
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
      triggerShake();
    } finally {
      setLoading(false);
    }
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const isSignUp = mode === "signup";
  const passwordsMismatch = isSignUp && confirmPassword.length > 0 && password !== confirmPassword;

  return (
    <main className="os-login" data-theme={theme ?? undefined}>
      <section className="os-login-hero">
        <div className="os-login-brand">
          <span className="os-login-mark">KP</span>
          <div>
            <strong>Life OS</strong>
            <small>Faith · Money · Growth</small>
          </div>
        </div>

        <div className="os-login-word">
          <span className="os-login-chip"><i className="fas fa-dove" /> Today&apos;s Word</span>
          {verse ? (
            <>
              <blockquote>{verse.text}</blockquote>
              <cite>{verse.ref}</cite>
            </>
          ) : (
            <div className="os-login-skel"><span /><span /><span /></div>
          )}
        </div>

        <ul className="os-login-points" aria-hidden="true">
          <li><i className="fas fa-wallet" />Every cedi, accounted for</li>
          <li><i className="fas fa-book-bible" />Scripture, prayer, disciplines</li>
          <li><i className="fas fa-chart-line" />Goals you can see moving</li>
        </ul>
      </section>

      <section className={`os-login-card${shake ? " shake" : ""}`}>
        <div className="os-login-tabs" role="tablist" aria-label="Account access mode">
          <button
            type="button"
            role="tab"
            aria-selected={!isSignUp}
            className={`os-login-tab${!isSignUp ? " is-active" : ""}`}
            onClick={() => switchMode("signin")}
            disabled={loading}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isSignUp}
            className={`os-login-tab${isSignUp ? " is-active" : ""}`}
            onClick={() => switchMode("signup")}
            disabled={loading}
          >
            Create account
          </button>
        </div>

        <header>
          <p>{isSignUp ? "Get started" : greeting}</p>
          <h1>{isSignUp ? "Create your account" : "Welcome back"}</h1>
          <span>
            {isSignUp
              ? "Start your own private Life OS workspace."
              : "Sign in to your private workspace."}
          </span>
        </header>

        <form onSubmit={handleSubmit} className="os-login-form" noValidate>
          {isSignUp && (
            <label className="os-login-field">
              <span>Your name <em className="os-login-opt">(optional)</em></span>
              <div>
                <i className="fas fa-user" />
                <input
                  type="text"
                  placeholder="How should Life OS greet you?"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                />
              </div>
            </label>
          )}

          <label className="os-login-field">
            <span>Email</span>
            <div>
              <i className="fas fa-envelope" />
              <input
                type="email"
                inputMode="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
          </label>

          <label className="os-login-field">
            <span>Password</span>
            <div>
              <i className="fas fa-lock" />
              <input
                type={show ? "text" : "password"}
                placeholder={isSignUp ? `At least ${MIN_PASSWORD_LENGTH} characters` : "Your password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={isSignUp ? MIN_PASSWORD_LENGTH : undefined}
                autoComplete={isSignUp ? "new-password" : "current-password"}
                autoFocus={!isSignUp && Boolean(email)}
              />
              <button
                type="button"
                className="os-login-eye"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
              >
                <i className={`fas fa-${show ? "eye-slash" : "eye"}`} />
              </button>
            </div>
            {isSignUp && (
              <small className="os-login-hint">
                At least {MIN_PASSWORD_LENGTH} characters. Each account is completely private.
              </small>
            )}
          </label>

          {isSignUp && (
            <label className="os-login-field">
              <span>Confirm password</span>
              <div className={passwordsMismatch ? "is-invalid" : undefined}>
                <i className="fas fa-shield-halved" />
                <input
                  type={show ? "text" : "password"}
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                />
              </div>
              {passwordsMismatch && !error && (
                <small className="os-login-hint is-error">Passwords don&apos;t match yet.</small>
              )}
            </label>
          )}

          {error && (
            <p className="os-login-error" role="alert">
              <i className="fas fa-circle-exclamation" /> <span>{error}</span>
            </p>
          )}

          {info && (
            <div className="os-login-info" role="status">
              <i className="fas fa-envelope-circle-check" />
              <div>
                <p>{info}</p>
                {pendingConfirmEmail && (
                  <button
                    type="button"
                    className="os-login-inline-btn"
                    onClick={handleResend}
                    disabled={resending}
                  >
                    {resending ? "Sending…" : "Resend confirmation email"}
                  </button>
                )}
              </div>
            </div>
          )}

          <button type="submit" className="os-login-submit" disabled={loading}>
            {loading ? (
              <>
                <i className="fas fa-circle-notch fa-spin" />{" "}
                {isSignUp ? "Creating account…" : "Signing in…"}
              </>
            ) : isSignUp ? (
              <>
                Create account <i className="fas fa-arrow-right" />
              </>
            ) : (
              <>
                Sign in <i className="fas fa-arrow-right" />
              </>
            )}
          </button>
        </form>

        <div className="os-login-switch">
          {isSignUp ? (
            <>
              Already have an account?{" "}
              <button type="button" onClick={() => switchMode("signin")} disabled={loading}>
                Sign in
              </button>
            </>
          ) : (
            <>
              New here?{" "}
              <button type="button" onClick={() => switchMode("signup")} disabled={loading}>
                Create an account
              </button>
            </>
          )}
        </div>

        <footer>
          <i className="fas fa-shield-halved" /> Private · protected by your account and row-level security
        </footer>
      </section>
    </main>
  );
}
