import { copy } from "./copy";

/** Shown when Supabase env vars are missing: the setup steps. */
export function SetupScreen() {
  return (
    <div className="auth">
      <div>
        <div className="wordmark">{copy.app.title}</div>
        <div className="auth-rule" />
        <p className="lede mt-md">{copy.setup.lede}</p>
        <ol className="setup-steps">
          {copy.setup.steps.map((s) => (
            <li key={s.before}>
              {s.before}
              {s.code && <code>{s.code}</code>}
              {s.after}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
