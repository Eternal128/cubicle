// Settings, in the browser: shape the team (names, specialties, models),
// set spending caps, name the office, and check the machine is ready. Saving
// applies at once and writes .cubicle/config.json.
import { type FormEvent, useEffect, useRef, useState } from "react";
import { MAX_WORKERS, WORKER_NAMES } from "../../shared/names.js";
import type { Settings } from "../../shared/schemas.js";
import { SKILL_KEYS, SKILLS } from "../../shared/skills.js";
import type { SetupCheck } from "../../shared/types.js";
import { api, HOSTED_DEMO } from "../data/client.js";

type Tab = "team" | "spending" | "office" | "setup";
const TABS: [Tab, string][] = [
  ["team", "Team"],
  ["spending", "Spending and model"],
  ["office", "Office"],
  ["setup", "Setup"],
];
const MODELS = ["", "haiku", "sonnet", "opus"];

export function SettingsModal({ onClose, initialTab = "team" }: { onClose: () => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [form, setForm] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void api.getSettings().then((s) => (s ? setForm(s) : setError("Couldn't load the settings.")));
    closeRef.current?.focus();
  }, []);

  const update = (patch: Partial<Settings>) => {
    setSaved(false);
    setForm((f) => (f ? { ...f, ...patch } : f));
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    const problem = await api.saveSettings(form);
    setBusy(false);
    setError(problem);
    setSaved(!problem);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="section-head">
          <h2 id="settings-title">Settings</h2>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close (Esc)">
            ×
          </button>
        </header>
        <div className="tabs" role="tablist">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={`tab${tab === key ? " on" : ""}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "setup" ? (
          <SetupChecklist />
        ) : !form ? (
          <p className="muted">{error ?? "Loading…"}</p>
        ) : (
          <form onSubmit={save} className="settings-form">
            {tab === "team" && <TeamEditor team={form.team} onChange={(team) => update({ team })} />}
            {tab === "spending" && (
              <>
                <label className="field">
                  <span>Model for the team</span>
                  <select value={form.model ?? ""} onChange={(e) => update({ model: e.target.value || undefined })}>
                    {MODELS.map((m) => (
                      <option key={m} value={m}>
                        {m || "Claude Code's default"}
                      </option>
                    ))}
                  </select>
                  <small>Each worker can have their own on the Team tab.</small>
                </label>
                <label className="field">
                  <span>Budget per turn (US$)</span>
                  <input
                    type="number"
                    min={0.05}
                    max={50}
                    step={0.05}
                    value={form.turnBudgetUsd}
                    onChange={(e) => update({ turnBudgetUsd: Number(e.target.value) })}
                  />
                  <small>Claude Code stops a single turn at about this much.</small>
                </label>
                <label className="field">
                  <span>Budget per agent (US$)</span>
                  <input
                    type="number"
                    min={0.5}
                    max={500}
                    step={0.5}
                    value={form.agentBudgetUsd}
                    onChange={(e) => update({ agentBudgetUsd: Number(e.target.value) })}
                  />
                  <small>At this total, the agent stops and asks you. Raising it lets stopped agents carry on.</small>
                </label>
                <label className="field">
                  <span>Extra commands workers may run</span>
                  <textarea
                    rows={3}
                    value={form.workerAllowedTools.join("\n")}
                    placeholder={"Bash(make test:*)\nBash(pnpm test:*)"}
                    onChange={(e) =>
                      update({
                        workerAllowedTools: e.target.value
                          .split("\n")
                          .map((l) => l.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                  <small>One Claude Code permission rule per line, like your project's test command.</small>
                </label>
              </>
            )}
            {tab === "office" && (
              <label className="field">
                <span>Office name</span>
                <input
                  value={form.officeName ?? ""}
                  maxLength={40}
                  placeholder="Like “Skunkworks”"
                  onChange={(e) => update({ officeName: e.target.value || undefined })}
                />
                <small>Shown in the top bar and the browser tab.</small>
              </label>
            )}
            <footer className="settings-foot">
              {error && <p className="error small">{error}</p>}
              {saved && (
                <p className="ok small">Saved{HOSTED_DEMO ? " (for this visit)" : " to .cubicle/config.json"}. It applies right away.</p>
              )}
              <button className="btn primary" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </button>
            </footer>
          </form>
        )}
      </section>
    </div>
  );
}

function TeamEditor({ team, onChange }: { team: Settings["team"]; onChange: (team: Settings["team"]) => void }) {
  const set = (i: number, patch: Partial<Settings["team"][number]>) => onChange(team.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const nextName = () =>
    WORKER_NAMES.find((n) => !team.some((m) => m.name.toLowerCase() === n.toLowerCase())) ?? `Worker${team.length + 1}`;
  return (
    <div className="team-editor">
      <p className="muted small">
        Each worker has a specialty: the lead sends them the work it suits. Renaming someone means they leave and someone new joins.
      </p>
      <ol className="team-rows">
        {team.map((m, i) => (
          <li key={i} className="team-row">
            <label className="sr-only" htmlFor={`name-${i}`}>
              Name
            </label>
            <input
              id={`name-${i}`}
              value={m.name}
              maxLength={16}
              onChange={(e) => set(i, { name: e.target.value })}
              aria-label={`Worker ${i + 1} name`}
            />
            <select
              value={m.skill}
              onChange={(e) => set(i, { skill: e.target.value as typeof m.skill })}
              aria-label={`${m.name}'s specialty`}
            >
              {SKILL_KEYS.map((k) => (
                <option key={k} value={k}>
                  {SKILLS[k].title}
                </option>
              ))}
            </select>
            <select value={m.model ?? ""} onChange={(e) => set(i, { model: e.target.value || undefined })} aria-label={`${m.name}'s model`}>
              {MODELS.map((model) => (
                <option key={model} value={model}>
                  {model || "Team model"}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="icon-btn"
              disabled={team.length <= 1}
              onClick={() => onChange(team.filter((_, j) => j !== i))}
              aria-label={`Remove ${m.name}`}
              title="Remove"
            >
              ×
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="btn small"
        disabled={team.length >= MAX_WORKERS}
        onClick={() => onChange([...team, { name: nextName(), skill: SKILL_KEYS[team.length % SKILL_KEYS.length]! }])}
      >
        Add a worker
      </button>
      {team.length >= MAX_WORKERS && <small className="muted"> The office has room for {MAX_WORKERS}.</small>}
    </div>
  );
}

export function SetupChecklist() {
  const [checks, setChecks] = useState<SetupCheck[] | null>(null);
  const [busy, setBusy] = useState(true);
  const run = async () => {
    setBusy(true);
    setChecks(await api.setup());
    setBusy(false);
  };
  useEffect(() => void run(), []);
  const ready = checks?.every((c) => c.ok || !c.required);
  return (
    <div className="setup">
      {checks === null ? (
        <p className="muted">{busy ? "Checking…" : "Couldn't run the checks."}</p>
      ) : (
        <>
          <p className={ready ? "ok" : "error"}>{ready ? "Ready for real agents." : "Not ready yet: fix the items marked ✗."}</p>
          <ul className="checks">
            {checks.map((c) => (
              <li key={c.name} className={c.ok ? "check-ok" : c.required ? "check-bad" : "check-warn"}>
                <span className="check-mark" aria-hidden="true">
                  {c.ok ? "✓" : c.required ? "✗" : "!"}
                </span>
                <span className="check-body">
                  <strong>{c.name}</strong> <span className="muted">{c.detail}</span>
                  {!c.ok && c.fix && <span className="check-fix">{c.fix}</span>}
                  {!c.ok && c.command && (
                    <span className="check-cmd">
                      <code>{c.command}</code>
                      <button type="button" className="btn small" onClick={() => void navigator.clipboard?.writeText(c.command!)}>
                        Copy
                      </button>
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="btn small" onClick={() => void run()} disabled={busy}>
        {busy ? "Checking…" : "Check again"}
      </button>
    </div>
  );
}

/** First visit (real mode only): what this is, whether the machine is ready, where to start. */
export function Welcome({ onClose, onOpenSettings }: { onClose: () => void; onOpenSettings: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal welcome"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="welcome-title">Welcome to your office</h2>
        <ol className="welcome-steps">
          <li>
            <strong>Tell the lead what you want.</strong> They split it into small tasks and hand each to the worker it suits.
          </li>
          <li>
            <strong>Watch them work.</strong> Each worker codes on their own branch, then opens a pull request.
          </li>
          <li>
            <strong>You review and merge.</strong> Answer their questions in "Needs you". Nothing merges without you.
          </li>
        </ol>
        <h3 className="small muted">Is this machine ready?</h3>
        <SetupChecklist />
        <footer className="settings-foot">
          <button className="btn" onClick={onOpenSettings}>
            Set up the team
          </button>
          <button className="btn primary" onClick={onClose}>
            Let's go
          </button>
        </footer>
      </section>
    </div>
  );
}
