import { useState, type FormEvent } from "react";
import { CrewLogo } from "./Icons";

export function UnauthorizedScreen({
  onSubmitToken,
}: {
  onSubmitToken: (token: string) => void;
}) {
  const [showManual, setShowManual] = useState(false);
  const [tokenInput, setTokenInput] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = tokenInput.trim();
    if (!trimmed) return;
    onSubmitToken(trimmed);
  };

  return (
    <div className="min-h-full flex items-center justify-center p-6 bg-app text-fg">
      <div className="w-full max-w-md rounded-2xl bg-surface border border-border-default p-7 space-y-5">
        <div className="flex items-center gap-2.5 text-fg">
          <CrewLogo className="w-7 h-7 text-accent" />
          <span className="text-base font-semibold tracking-tight">crewbase</span>
        </div>

        <div className="space-y-2">
          <h1 className="text-lg font-semibold text-fg m-0">Authentication required</h1>
          <p className="text-sm text-fg-secondary m-0 leading-relaxed">
            Open the link printed by{" "}
            <code className="px-1.5 py-0.5 rounded bg-code-bg border border-border-subtle font-mono text-xs text-fg">
              crewbase
            </code>{" "}
            in your terminal (or run{" "}
            <code className="px-1.5 py-0.5 rounded bg-code-bg border border-border-subtle font-mono text-xs text-fg">
              crewbase url
            </code>
            ).
          </p>
        </div>

        <div className="rounded-lg bg-elevated border border-border-subtle px-3.5 py-2.5 text-xs text-fg-muted">
          crewbase stays local on <span className="font-mono text-fg-secondary">127.0.0.1</span> and
          protects every API call with your per-install token.
        </div>

        {!showManual ? (
          <button
            type="button"
            onClick={() => setShowManual(true)}
            className="text-xs text-fg-muted hover:text-fg underline underline-offset-2"
          >
            Or paste a token manually
          </button>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2.5 pt-1">
            <label htmlFor="manual-token" className="block text-xs font-medium text-fg-secondary">
              Access token
            </label>
            <div className="flex gap-2">
              <input
                id="manual-token"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste token from ~/.crewbase/token"
                autoFocus
                className="flex-1 px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm text-fg placeholder:text-fg-muted"
              />
              <button
                type="submit"
                disabled={!tokenInput.trim()}
                className="px-3.5 py-1.5 rounded-lg btn-plate bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-sm font-medium transition-colors"
              >
                Connect
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
