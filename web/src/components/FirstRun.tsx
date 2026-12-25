import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Bot, CreateBotPayload, PermissionLevel, ProviderId, ProviderInfo, Thread } from "../types";
import { encodeFace, faceFromSeed, type FaceState } from "../faces/core";
import { Face } from "../faces/Face";
import { crewStore } from "../store";
import { CheckIcon, ChevronRightIcon, FolderIcon, RefreshIcon } from "./Icons";
import { ProviderBadge } from "./ProviderBadge";
import { Spinner } from "./ui/Spinner";

/**
 * The first screen a new user sees: three short steps to a bot that has
 * already answered once. Pick an agent, pick a folder, pick a job.
 */

interface Template {
  id: string;
  title: string;
  blurb: string;
  handle: string;
  name: string;
  job: string;
  permission: PermissionLevel;
  starter: string;
}

const TEMPLATES: Template[] = [
  {
    id: "coder",
    title: "Coder",
    blurb: "Writes and fixes code, runs the tests",
    handle: "coder",
    name: "Coder",
    job: "Write and fix code in this project. Keep changes small, run the tests, and explain what you changed in plain words.",
    permission: "workspace",
    starter: "Look around this folder and tell me in five short bullets what this project is and how to run it.",
  },
  {
    id: "reviewer",
    title: "Reviewer",
    blurb: "Reads changes and flags risks, edits nothing",
    handle: "reviewer",
    name: "Reviewer",
    job: "Review changes for bugs, security problems and unclear code. Suggest fixes but don't apply them.",
    permission: "read-only",
    starter: "Review the most recent changes here (the git diff, or the last commit) and list anything risky.",
  },
  {
    id: "scout",
    title: "Researcher",
    blurb: "Answers questions with sources",
    handle: "scout",
    name: "Scout",
    job: "Research questions in this folder and on the web, and answer briefly with sources.",
    permission: "read-only",
    starter: "What are the three most useful things you could help me with in this folder? Keep it short.",
  },
  {
    id: "writer",
    title: "Writer",
    blurb: "Docs, READMEs and release notes",
    handle: "writer",
    name: "Writer",
    job: "Write and edit docs, READMEs and release notes in a clear, friendly voice.",
    permission: "workspace",
    starter: "Read the README here and suggest the three edits that would help a new user most.",
  },
];

const CUSTOM_STARTER =
  "Introduce yourself in two sentences, then suggest one thing you could do for me in this folder.";

type Step = 0 | 1 | 2;

function providerState(p: ProviderInfo): "ready" | "sign-in" | "missing" | "installed" {
  if (!p.installed) return "missing";
  if (p.auth === "signed-out") return "sign-in";
  if (p.auth === "signed-in") return "ready";
  return "installed";
}

const STATE_LABEL = {
  ready: "Ready",
  "sign-in": "Needs sign-in",
  missing: "Not installed",
  installed: "Installed",
} as const;

export function FirstRun({
  providers,
  onCreate,
  onOpenThread,
  onSetUpManually,
}: {
  providers: ProviderInfo[];
  onCreate: (payload: CreateBotPayload) => Promise<{ bot: Bot; dmThread?: Thread } | null>;
  onOpenThread: (threadId: string) => void;
  onSetUpManually: () => void;
}) {
  const real = useMemo(() => providers.filter((p) => p.id !== "mock"), [providers]);
  const hasMock = providers.some((p) => p.id === "mock");
  const firstReady =
    real.find((p) => providerState(p) === "ready")?.id ??
    real.find((p) => p.installed && p.auth !== "signed-out")?.id ??
    null;

  // finish() awaits; read the latest callback afterwards so it sees the new thread.
  const openThreadRef = useRef(onOpenThread);
  openThreadRef.current = onOpenThread;

  const [step, setStep] = useState<Step>(0);
  const [direction, setDirection] = useState(1);
  const [provider, setProvider] = useState<ProviderId | null>(firstReady);
  const [workspace, setWorkspace] = useState("");
  const [templateId, setTemplateId] = useState<string>("coder");
  const [customJob, setCustomJob] = useState("");
  const [starter, setStarter] = useState(TEMPLATES[0].starter);
  const [starterTouched, setStarterTouched] = useState(false);
  const [checking, setChecking] = useState(false);
  const [creating, setCreating] = useState(false);

  // Providers can arrive after first paint, or change after "Check again".
  useEffect(() => {
    if (!provider && firstReady) setProvider(firstReady);
  }, [firstReady, provider]);

  const template = TEMPLATES.find((t) => t.id === templateId) ?? null;
  useEffect(() => {
    if (starterTouched) return;
    setStarter(template ? template.starter : CUSTOM_STARTER);
  }, [template, starterTouched]);

  const heroHandle = template?.handle ?? "helper";
  const heroState: FaceState = creating ? "working" : step === 0 ? "idle" : step === 1 ? "thinking" : "talking";

  const canPickFolder = typeof window !== "undefined" && Boolean(window.crewbaseDesktop?.pickFolder);
  const selected = providers.find((p) => p.id === provider) ?? null;

  const go = (next: Step) => {
    setDirection(next > step ? 1 : -1);
    setStep(next);
  };

  const checkAgain = async () => {
    setChecking(true);
    try {
      await crewStore.refreshProviders();
    } finally {
      setChecking(false);
    }
  };

  const chooseFolder = async () => {
    const picked = await window.crewbaseDesktop?.pickFolder?.();
    if (picked) setWorkspace(picked);
  };

  const canFinish =
    Boolean(provider) && (template !== null || customJob.trim().length > 0) && starter.trim().length > 0;

  const finish = async () => {
    if (!provider || !canFinish || creating) return;
    setCreating(true);
    const base = template ?? {
      handle: "helper",
      name: "Helper",
      job: customJob.trim(),
      permission: "workspace" as PermissionLevel,
    };
    try {
      const res = await onCreate({
        handle: base.handle,
        name: base.name,
        emoji: encodeFace(faceFromSeed(base.handle)),
        job: base.job,
        provider,
        permission: base.permission,
        workspace: workspace.trim() || null,
      });
      if (res?.dmThread) {
        await crewStore.sendMessage(res.dmThread.id, starter.trim());
        openThreadRef.current(res.dmThread.id);
      } else if (res) {
        crewStore.pushToast(`${res.bot.name} is ready. Open its chat from the sidebar to say hello.`, "info");
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex-1 flex items-start sm:items-center justify-center p-6 overflow-y-auto">
      <div className="w-full max-w-xl space-y-4">
        <div className="space-y-1.5 text-center">
          <div className="flex justify-center pb-1" aria-hidden="true">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={heroHandle}
                initial={{ y: 18, scale: 0.82, opacity: 0 }}
                animate={{ y: 0, scale: 1, opacity: 1 }}
                exit={{ y: -10, scale: 0.9, opacity: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 24 }}
              >
                <Face spec={faceFromSeed(heroHandle)} size={128} state={heroState} />
              </motion.div>
            </AnimatePresence>
          </div>
          <h1 className="page-title plate text-[30px] sm:text-[34px] text-fg m-0" data-t="Set up your first bot">
            Set up your first bot
          </h1>
          <p className="text-sm text-fg-secondary m-0">
            Three quick steps. Bots run on the agent CLIs you already use, on this computer.
          </p>
        </div>

        <ol className="flex items-center justify-center gap-2 m-0 p-0 list-none" aria-label="Setup steps">
          {["Agent", "Folder", "Job"].map((label, i) => (
            <li key={label} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => i < step && go(i as Step)}
                disabled={i > step}
                aria-current={i === step ? "step" : undefined}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  i === step
                    ? "bg-accent-soft text-accent-text"
                    : i < step
                      ? "text-fg-secondary hover:bg-hover"
                      : "text-fg-muted"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] transition-colors ${
                    i < step ? "bg-success text-white" : i === step ? "bg-accent text-accent-fg" : "bg-elevated"
                  }`}
                >
                  {i < step ? <CheckIcon className="w-2.5 h-2.5" /> : i + 1}
                </span>
                {label}
              </button>
              {i < 2 && <span className="w-6 h-px bg-border-default" aria-hidden="true" />}
            </li>
          ))}
        </ol>

        <div className="rounded-2xl bg-surface border border-border-default overflow-hidden">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={step}
              custom={direction}
              initial={{ opacity: 0, x: direction * 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: direction * -24 }}
              transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
              className="p-6 space-y-4"
            >
              {step === 0 && (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-fg m-0">Which agent should do the work?</h2>
                      <p className="text-xs text-fg-muted m-0 mt-1">
                        Pick one that's ready. You can add bots on other agents later.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void checkAgain()}
                      disabled={checking}
                      className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-border-default hover:bg-hover text-xs text-fg-secondary transition-colors disabled:opacity-60"
                    >
                      {checking ? <Spinner size={12} /> : <RefreshIcon className="w-3 h-3" />}
                      Check again
                    </button>
                  </div>

                  <div className="space-y-2" role="radiogroup" aria-label="Agent">
                    {real.map((p) => {
                      const st = providerState(p);
                      const usable = st !== "missing";
                      const isSelected = provider === p.id;
                      const command = st === "missing" ? p.installCommand : st === "sign-in" ? p.signInCommand : undefined;
                      return (
                        <div
                          key={p.id}
                          className={`rounded-xl border transition-colors ${
                            isSelected ? "border-accent bg-accent-soft/40" : "border-border-subtle"
                          }`}
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            disabled={!usable}
                            onClick={() => setProvider(p.id)}
                            className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left disabled:cursor-not-allowed"
                          >
                            <ProviderBadge provider={p.id} compact />
                            <span className="flex-1 min-w-0">
                              <span className="block text-sm font-medium text-fg truncate">{p.label}</span>
                              <span className="block text-[11px] font-mono text-fg-muted truncate">
                                {p.installed ? p.version ?? p.binary : "Not on this computer yet"}
                              </span>
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                st === "missing"
                                  ? "bg-elevated text-fg-muted"
                                  : st === "sign-in"
                                    ? "bg-warning-soft text-warning-text"
                                    : "bg-success-soft text-success-text"
                              }`}
                            >
                              {STATE_LABEL[st]}
                            </span>
                          </button>
                          {command && (
                            <div className="px-3.5 pb-2.5 -mt-0.5 flex items-center gap-2 text-xs text-fg-secondary">
                              <span>{st === "missing" ? "Install:" : "Sign in:"}</span>
                              <code className="px-1.5 py-0.5 rounded bg-code-bg border border-border-subtle font-mono text-[11.5px] text-fg select-all truncate">
                                {command}
                              </code>
                              <button
                                type="button"
                                onClick={() => void navigator.clipboard?.writeText(command)}
                                className="px-1.5 py-0.5 rounded bg-elevated hover:bg-hover border border-border-subtle text-[11px] transition-colors"
                              >
                                Copy
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {!real.some((p) => p.installed) && (
                    <p className="text-xs text-fg-muted m-0">
                      Run one install command in a terminal, sign in, then press Check again.
                      {hasMock && " Or try Crewbase first with the demo agent."}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-3 pt-1">
                    {hasMock ? (
                      <button
                        type="button"
                        onClick={() => {
                          setProvider("mock");
                          go(1);
                        }}
                        className="text-xs text-fg-muted hover:text-fg underline-offset-2 hover:underline"
                      >
                        Try the demo agent
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => go(1)}
                      disabled={!provider}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg btn-plate bg-accent hover:bg-accent-hover text-accent-fg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Continue
                      <ChevronRightIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <div>
                    <h2 className="text-base font-semibold text-fg m-0">Where should it work?</h2>
                    <p className="text-xs text-fg-muted m-0 mt-1">
                      Point it at a project folder, or let it keep its own. Edits stay inside this folder.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <FolderIcon className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted" />
                      <input
                        value={workspace}
                        onChange={(e) => setWorkspace(e.target.value)}
                        placeholder="Its own folder (default)"
                        spellCheck={false}
                        aria-label="Project folder"
                        className="w-full pl-8 pr-3 py-2 rounded-lg bg-elevated border border-border-default focus:border-accent outline-none text-sm font-mono text-fg placeholder:text-fg-muted placeholder:font-sans"
                      />
                    </div>
                    {canPickFolder && (
                      <button
                        type="button"
                        onClick={() => void chooseFolder()}
                        className="shrink-0 px-3 py-2 rounded-lg border border-border-default hover:bg-hover text-sm text-fg-secondary transition-colors"
                      >
                        Choose…
                      </button>
                    )}
                  </div>
                  {!canPickFolder && (
                    <p className="text-[11px] text-fg-muted m-0">Paste the full path, like ~/code/my-app or /Users/you/code/my-app.</p>
                  )}

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => go(0)}
                      className="px-3 py-2 rounded-lg text-sm text-fg-secondary hover:bg-hover transition-colors"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() => go(2)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg btn-plate bg-accent hover:bg-accent-hover text-accent-fg text-sm font-medium transition-colors"
                    >
                      {workspace.trim() ? "Continue" : "Use its own folder"}
                      <ChevronRightIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <div>
                    <h2 className="text-base font-semibold text-fg m-0">What should it do?</h2>
                    <p className="text-xs text-fg-muted m-0 mt-1">
                      Start from a role, or say it in one line. You can change everything later.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Role">
                    {TEMPLATES.map((t) => {
                      const on = templateId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => {
                            setTemplateId(t.id);
                            setCustomJob("");
                          }}
                          className={`text-left px-3 py-2.5 rounded-xl border transition-all active:scale-[0.98] ${
                            on ? "border-accent bg-accent-soft/40" : "border-border-subtle hover:border-border-default hover:bg-hover"
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <Face spec={faceFromSeed(t.handle)} size={40} state={on ? "happy" : "idle"} look={false} />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-fg">{t.title}</span>
                              <span className="block text-[11.5px] text-fg-muted mt-0.5">{t.blurb}</span>
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <input
                    value={customJob}
                    onChange={(e) => {
                      setCustomJob(e.target.value);
                      setTemplateId(e.target.value.trim() ? "custom" : "coder");
                    }}
                    placeholder="Or describe it: “Keeps my Python scripts tidy and tested”"
                    aria-label="Describe the bot in one line"
                    className="w-full px-3 py-2 rounded-lg bg-elevated border border-border-default focus:border-accent outline-none text-sm text-fg placeholder:text-fg-muted"
                  />

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-fg-secondary">First message</span>
                    <textarea
                      value={starter}
                      onChange={(e) => {
                        setStarter(e.target.value);
                        setStarterTouched(true);
                      }}
                      rows={2}
                      className="w-full px-3 py-2 rounded-lg bg-elevated border border-border-default focus:border-accent outline-none text-sm text-fg resize-none"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => go(1)}
                      className="px-3 py-2 rounded-lg text-sm text-fg-secondary hover:bg-hover transition-colors"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() => void finish()}
                      disabled={!canFinish || creating}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg btn-plate bg-accent hover:bg-accent-hover text-accent-fg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {creating && <Spinner size={13} />}
                      {creating ? "Creating…" : `Create ${template?.name ?? "Helper"} and say hello`}
                    </button>
                  </div>
                  {selected && (
                    <p className="text-[11px] text-fg-muted m-0 text-right">
                      Runs on {selected.label}
                      {workspace.trim() ? ` in ${workspace.trim()}` : " in its own folder"}.
                    </p>
                  )}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="text-center">
          <button
            type="button"
            onClick={onSetUpManually}
            className="text-xs text-fg-muted hover:text-fg underline-offset-2 hover:underline"
          >
            I'll set everything up myself
          </button>
        </div>
      </div>
    </div>
  );
}
