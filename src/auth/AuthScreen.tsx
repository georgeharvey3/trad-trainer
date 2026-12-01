import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { AlertIcon, MailIcon } from "../components/Icons";
import { copy } from "../copy";

type Mode = "signin" | "signup";

/** Plain-words versions of the auth errors people actually hit. */
function friendly(message: string): string {
  const t = copy.auth.errors;
  if (/invalid login credentials/i.test(message)) return t.badLogin;
  if (/email not confirmed/i.test(message)) return t.unconfirmed;
  if (/already registered/i.test(message)) return t.taken;
  return t.generic;
}

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) setSentTo(email);
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : ""));
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <div className="auth">
        <div className="wordmark">{copy.app.title}</div>
        <div className="auth-rule" />
        <div className="stack center gap-sm" style={{ alignItems: "center", marginTop: 64 }}>
          <span style={{ color: "var(--color-accent)" }}>
            <MailIcon />
          </span>
          <h1 className="h2 mt-xs">{copy.auth.checkEmail}</h1>
          <p className="lede" style={{ maxWidth: 300 }}>
            {copy.auth.sent.before}
            <b className="strong">{sentTo}</b>
            {copy.auth.sent.after}
          </p>
        </div>
        <div className="stack gap-sm mt-xl">
          <button
            className="btn btn-primary btn-block btn-lg"
            onClick={() => {
              setSentTo(null);
              setMode("signin");
            }}
          >
            {copy.auth.backToSignIn}
          </button>
          <button
            className="btn btn-quiet btn-block"
            onClick={() => {
              setSentTo(null);
              setMode("signup");
              setEmail("");
            }}
          >
            {copy.auth.otherEmail}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="wordmark">{copy.app.title}</div>
      <div className="auth-rule" />
      <form className="stack gap-md mt-xl" onSubmit={onSubmit} noValidate={false}>
        {error && (
          <div className="banner error" role="alert">
            <AlertIcon />
            <span>{error}</span>
          </div>
        )}
        <div className="field">
          <label className="label" htmlFor="auth-email">
            {copy.auth.email}
          </label>
          <input
            id="auth-email"
            className="input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={busy}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="auth-pw">
            {copy.auth.password}
          </label>
          <div className="pw-wrap">
            <input
              id="auth-pw"
              className="input"
              type={showPw ? "text" : "password"}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
              disabled={busy}
              aria-invalid={!!error && mode === "signin"}
              aria-describedby={mode === "signup" ? "auth-pw-hint" : undefined}
            />
            <button type="button" className="btn btn-text btn-sm" onClick={() => setShowPw(!showPw)} aria-pressed={showPw}>
              {showPw ? copy.auth.hide : copy.auth.show}
            </button>
          </div>
          {mode === "signup" && (
            <span id="auth-pw-hint" className="hint" style={password.length >= 6 ? { color: "var(--color-good)" } : undefined}>
              {copy.auth.pwHint}
            </span>
          )}
        </div>
        <button className="btn btn-primary btn-block btn-lg mt-xs" type="submit" disabled={busy} aria-busy={busy}>
          {busy && <span className="spinner" />}
          {busy
            ? mode === "signup"
              ? copy.auth.creatingAccount
              : copy.auth.signingIn
            : mode === "signup"
              ? copy.auth.createAccount
              : copy.auth.signIn}
        </button>
      </form>
      <div className="stack center gap-2xs push" style={{ borderTop: "1px solid var(--color-rule)", paddingTop: 18, marginTop: 40 }}>
        <button
          className="btn btn-text"
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setError(null);
          }}
        >
          {mode === "signin" ? copy.auth.toSignUp : copy.auth.toSignIn}
        </button>
      </div>
    </div>
  );
}
