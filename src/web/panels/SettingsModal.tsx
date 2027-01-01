// Settings, in the browser: shape the team (names, specialties, models),
// set spending caps, name the office, and check the machine is ready. Saving
// applies at once and writes .cubicle/config.json.
import { type FormEvent, useEffect, useRef, useState } from "react";
import { CHECKERS } from "../../shared/checkers.js";
import { COST_PROFILES, type CostProfile, PROFILE_INFO } from "../../shared/cost-profiles.js";
import { MAX_WORKERS, WORKER_NAMES } from "../../shared/names.js";
import { SECRET_MASK } from "../../shared/mask.js";
import type { McpServer, Settings } from "../../shared/schemas.js";
import { SKILL_KEYS, SKILLS } from "../../shared/skills.js";
import type { ProjectStack, SetupCheck } from "../../shared/types.js";
import { allowRulesFor } from "../../shared/stack.js";
import { api, HOSTED_DEMO } from "../data/client.js";
import { Icon } from "../ui/Icon.js";
import { Modal } from "../ui/Modal.js";
import { duplicateServer, linesOf, newServerName, type ServerDraft, serverDrafts, serversFrom, unsaved } from "./settings-edits.js";
import "./settings.css";

type Tab = "team" | "spending" | "project" | "tools" | "office" | "setup";
const TABS: [Tab, string][] = [
  ["team", "Team"],
  ["spending", "Running"],
  ["project", "Project"],
  ["tools", "Tools and keys"],
  ["office", "Office"],
  ["setup", "Setup"],
];
const MODELS = ["", "haiku", "sonnet", "opus"];

/**
 * The websites to save: your edits to the list, applied to the list as it is
 * now. A site an agent got allowed (Needs you, or your own Claude Code) after
 * this window opened stays, unless you removed it here yourself.
 */
export function mergeSites(loaded: string[], edited: string[], latest: string[]): string[] {
  const removed = new Set(loaded.filter((d) => !edited.includes(d)));
  return [...new Set([...edited, ...latest.filter((d) => !removed.has(d))])];
}

export function SettingsModal({
  onClose,
  stack,
  initialTab = "team",
}: {
  onClose: () => void;
  stack?: ProjectStack | null;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [form, setForm] = useState<Settings | null>(null);
  /** The settings as this window loaded them (or last saved them): what the form's edits are measured from. */
  const [loaded, setLoaded] = useState<Settings | null>(null);
  const [servers, setServers] = useState<ServerDraft[]>([]);
  /** You asked to close with edits that aren't saved. */
  const [asking, setAsking] = useState(false);
  /** Bumped when Save brings in websites allowed elsewhere, so the list shows them. */
  const [sitesVersion, setSitesVersion] = useState(0);
  const [envVersion, setEnvVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  /** Start from these settings: what was loaded, or what was just saved. */
  const startFrom = (s: Settings) => {
    setForm(s);
    setLoaded(s);
    setServers(serverDrafts(s.mcpServers));
  };
  useEffect(() => {
    void api.getSettings().then((s) => (s ? startFrom(s) : setError("Couldn't load the settings.")));
  }, []);

  // Escape, the backdrop and the x all close the window; none of them may throw away your edits without a word.
  const askToClose = () => {
    if (asking) setAsking(false); // Escape on the question goes back to the edits
    else if (unsaved(loaded, form, servers)) setAsking(true);
    else onClose();
  };

  const update = (patch: Partial<Settings>) => {
    setSaved(false);
    setForm((f) => (f ? { ...f, ...patch } : f));
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const problemHere = maskedUnderNewName(loaded?.env, form.env) ?? duplicateServer(servers);
    if (problemHere) {
      setError(problemHere);
      setSaved(false);
      return;
    }
    setBusy(true);
    // Websites can be allowed while this window is open; the form's list would otherwise drop them.
    const latest = await api.getSettings();
    const sites = latest && loaded ? mergeSites(loaded.sandbox.allowedDomains, form.sandbox.allowedDomains, latest.sandbox.allowedDomains) : form.sandbox.allowedDomains;
    const toSave = { ...form, mcpServers: serversFrom(servers), sandbox: { ...form.sandbox, allowedDomains: sites } };
    // A variable is cleared only by name: the ones this window loaded that are no longer in the box.
    const clearEnv = removedEnvNames(loaded?.env, toSave.env);
    const problem = await api.saveSettings({ ...toSave, clearEnv });
    setBusy(false);
    setError(problem);
    setSaved(!problem);
    if (problem) return;
    // Start again from what was saved, as the server has it: the next save's cleared names are worked out from this.
    const fresh = await api.getSettings();
    startFrom(fresh ?? toSave);
    if (fresh) setEnvVersion((v) => v + 1); // the box shows the saved values masked, as on opening
    if (sites.join("\n") !== (fresh ?? form).sandbox.allowedDomains.join("\n")) setSitesVersion((v) => v + 1);
  };

  return (
    <Modal className="settings" labelledBy="settings-title" focus={closeRef} onClose={askToClose}>
      <header className="section-head">
        <h2 id="settings-title">Settings</h2>
        <button ref={closeRef} className="icon-btn" onClick={askToClose} aria-label="Close (Esc)">
          <Icon name="x" />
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
          {tab === "team" && (
            <>
              <TeamEditor team={form.team} onChange={(team) => update({ team })} />
              <p className="muted small checkers-intro">
                Checkers see every build before it reaches you, in this order. Each one you hire gets a room in the office.
              </p>
              {CHECKERS.map((c) => (
                <CheckerEditor
                  key={c.role}
                  value={form[c.role]}
                  onChange={(value) => update({ [c.role]: value } as Partial<Settings>)}
                  hire={`Hire ${c.a}`}
                  tag={c.tag}
                  who={c.title}
                  help={c.when}
                />
              ))}
            </>
          )}
          {tab === "spending" && (
            <>
              <label className="field">
                <span>Cost profile</span>
                <select value={form.costProfile} onChange={(e) => update({ costProfile: e.target.value as CostProfile })}>
                  {COST_PROFILES.map((p) => (
                    <option key={p} value={p}>
                      {PROFILE_INFO[p].label}
                    </option>
                  ))}
                </select>
                <small>{PROFILE_INFO[form.costProfile].help} A model you pick below, or for a seat on the Team tab, always wins.</small>
              </label>
              <label className="field">
                <span>Model for the team</span>
                <select value={form.model ?? ""} onChange={(e) => update({ model: e.target.value || undefined })}>
                  {MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m || (form.costProfile === "max" ? "Claude Code's default" : "Set by the cost profile")}
                    </option>
                  ))}
                </select>
                <small>Puts every agent on one model. Each worker can have their own on the Team tab.</small>
              </label>
              <label className="field">
                <span>Model for the lead</span>
                <select value={form.leadModel ?? ""} onChange={(e) => update({ leadModel: e.target.value || undefined })}>
                  {MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m || "Team model"}
                    </option>
                  ))}
                </select>
                <small>Planning small requests rarely needs the biggest model. A cheaper one here cuts the cost of every request.</small>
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
                <CommandsField commands={form.workerAllowedTools} onChange={(workerAllowedTools) => update({ workerAllowedTools })} />
                <small>One Claude Code permission rule per line, like your project's test command.</small>
              </label>
              <SandboxFields key={sitesVersion} sandbox={form.sandbox} onChange={(sandbox) => update({ sandbox })} />
              <label className="field field-check">
                <input type="checkbox" checked={form.approvePlans} onChange={(e) => update({ approvePlans: e.target.checked })} />
                <span>Ask me before starting a plan</span>
                <small>The lead shows you its plan first, and no one starts until you click Start. Turn off to let the team go straight to work.</small>
              </label>
              <label className="field field-check">
                <input
                  type="checkbox"
                  checked={form.keepAgentsRunning}
                  onChange={(e) => update({ keepAgentsRunning: e.target.checked })}
                />
                <span>Keep agents working when Cubicle closes</span>
                <small>
                  An agent in the middle of a turn finishes it even if you close Cubicle or its terminal. Start Cubicle again to see what
                  they did. Stop team still stops everyone.
                </small>
              </label>
            </>
          )}
          {tab === "project" && (
            <ProjectTab
              stack={stack ?? null}
              allowed={form.workerAllowedTools}
              onAllow={(rule) => update({ workerAllowedTools: [...form.workerAllowedTools, rule] })}
            />
          )}
          {tab === "tools" && (
            <>
              <McpEditor
                list={servers}
                onChange={(next) => {
                  setSaved(false);
                  setServers(next);
                }}
              />
              <EnvEditor key={envVersion} env={form.env ?? {}} onChange={(env) => update({ env })} />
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
      {asking && <UnsavedQuestion onKeep={() => setAsking(false)} onDiscard={onClose} />}
    </Modal>
  );
}

/** Closing with unsaved edits: keep them or let them go. */
function UnsavedQuestion({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    keep.current?.focus();
    return () => before?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="unsaved" role="alertdialog" aria-labelledby="unsaved-title">
      <p id="unsaved-title">You have changes that aren't saved.</p>
      <button type="button" className="btn" onClick={onDiscard}>
        Close without saving
      </button>
      <button ref={keep} type="button" className="btn primary" onClick={onKeep}>
        Keep editing
      </button>
    </div>
  );
}

/** Permission rules as text. Keeps what you type as-is: a space or a new line at the end is where the next word goes. */
function CommandsField({ commands, onChange }: { commands: string[]; onChange: (commands: string[]) => void }) {
  const [text, setText] = useState(commands.join("\n"));
  return (
    <textarea
      rows={3}
      value={text}
      placeholder={"Bash(make test:*)\nBash(pnpm test:*)"}
      onChange={(e) => {
        setText(e.target.value);
        onChange(linesOf(e.target.value));
      }}
    />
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
              <Icon name="x" />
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
  const goRef = useRef<HTMLButtonElement>(null);
  return (
    <Modal className="welcome" labelledBy="welcome-title" focus={goRef} onClose={onClose}>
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
        <button ref={goRef} className="btn primary" onClick={onClose}>
          Let's go
        </button>
      </footer>
    </Modal>
  );
}

function parseLines(text: string): Record<string, string> {
  return Object.fromEntries(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.includes("="))
      .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim()]),
  );
}

function ProjectTab({ stack, allowed, onAllow }: { stack: ProjectStack | null; allowed: string[]; onAllow: (rule: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rules = allowRulesFor(stack);
  return (
    <div className="project-tab">
      {!stack || (stack.languages.length === 0 && !stack.test) ? (
        <p className="muted">
          Nothing detected. Cubicle looks for package.json, pyproject.toml, go.mod, Cargo.toml and the like at the repo root.
        </p>
      ) : (
        <dl className="stack">
          <div>
            <dt>Languages</dt>
            <dd>{stack.languages.join(", ") || "—"}</dd>
          </div>
          <div>
            <dt>Frameworks and tools</dt>
            <dd>{stack.frameworks.join(", ") || "—"}</dd>
          </div>
          {(["test", "typecheck", "lint", "build"] as const).map((k) =>
            stack[k] ? (
              <div key={k}>
                <dt>{k[0]!.toUpperCase() + k.slice(1)}</dt>
                <dd>
                  <code>{stack[k]}</code>
                </dd>
              </div>
            ) : null,
          )}
        </dl>
      )}
      <p className="muted small">Every agent is told this in its brief. Workers can run commands you allow below without asking.</p>
      {rules.length > 0 && (
        <ul className="allow-list">
          {rules.map((rule) => (
            <li key={rule}>
              <code>{rule}</code>
              {allowed.includes(rule) ? (
                <span className="ok small">Allowed</span>
              ) : (
                <button type="button" className="btn small" onClick={() => onAllow(rule)}>
                  Allow
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(await api.detectStack());
          setBusy(false);
        }}
      >
        {busy ? "Looking…" : "Detect again"}
      </button>
      <p role="status" className="error small">
        {error}
      </p>
    </div>
  );
}

function McpEditor({ list, onChange }: { list: ServerDraft[]; onChange: (list: ServerDraft[]) => void }) {
  const set = (i: number, patch: Partial<ServerDraft>) => onChange(list.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const toggleRole = (i: number, role: "lead" | "worker") => {
    const s = list[i]!.server;
    const roles = s.for.includes(role) ? s.for.filter((r) => r !== role) : [...s.for, role];
    if (roles.length > 0) set(i, { server: { ...s, for: roles } });
  };
  return (
    <div className="field">
      <span>Extra MCP servers</span>
      <small>
        Give agents more tools: a local command (like a database or browser server) or a remote URL. Applies from their next turn.
      </small>
      <ol className="mcp-list">
        {list.map((d, i) => (
          <li key={i} className="mcp-row">
            <input
              value={d.name}
              aria-label="Server name"
              placeholder="name"
              onChange={(e) => set(i, { name: e.target.value.toLowerCase() })}
            />
            {"command" in d.server ? (
              <input
                aria-label={`${d.name} command`}
                value={[d.server.command, ...d.server.args].join(" ")}
                placeholder="npx -y @modelcontextprotocol/server-postgres postgres://localhost/dev"
                onChange={(e) => {
                  const [command = "", ...args] = e.target.value.split(" ");
                  set(i, { server: { ...(d.server as Extract<McpServer, { command: string }>), command, args } });
                }}
              />
            ) : (
              <input
                aria-label={`${d.name} URL`}
                value={d.server.url}
                placeholder="https://mcp.example.com/mcp"
                onChange={(e) => set(i, { server: { ...(d.server as Extract<McpServer, { url: string }>), url: e.target.value } })}
              />
            )}
            <span className="mcp-roles">
              {(["lead", "worker"] as const).map((role) => (
                <label key={role}>
                  <input type="checkbox" checked={d.server.for.includes(role)} onChange={() => toggleRole(i, role)} />{" "}
                  {role === "lead" ? "Lead" : "Workers"}
                </label>
              ))}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Remove ${d.name}`}
              onClick={() => onChange(list.filter((_, j) => j !== i))}
            >
              <Icon name="x" />
            </button>
          </li>
        ))}
      </ol>
      <span className="mcp-add">
        <button
          type="button"
          className="btn small"
          onClick={() =>
            onChange([...list, { name: newServerName(list, "server"), server: { command: "", args: [], env: {}, for: ["worker"] } }])
          }
        >
          Add a command
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => onChange([...list, { name: newServerName(list, "remote"), server: { url: "https://", headers: {}, for: ["worker"] } }])}
        >
          Add a URL
        </button>
      </span>
    </div>
  );
}

/** The names this window loaded that are gone from the box now: what a save must ask the server to clear. */
export function removedEnvNames(loaded: Record<string, string> | undefined, edited: Record<string, string> | undefined): string[] {
  // Own keys only: a variable may be called "constructor", which every object has.
  return Object.keys(loaded ?? {}).filter((name) => !Object.hasOwn(edited ?? {}, name));
}

/**
 * A masked value under a name that has none saved: the line was renamed, or
 * the mask pasted. The saved value stays with its old name, so saving would
 * drop it without a word. Returns the sentence to show, or null.
 */
export function maskedUnderNewName(loaded: Record<string, string> | undefined, edited: Record<string, string> | undefined): string | null {
  const name = Object.keys(edited ?? {}).find((key) => edited?.[key] === SECRET_MASK && !Object.hasOwn(loaded ?? {}, key));
  return name ? `Type a value for ${name}: renaming a variable doesn't carry its saved value.` : null;
}

/** KEY=value lines. Keeps what you type as-is (half-typed lines too) and sends the parsed variables up. */
function EnvEditor({ env, onChange }: { env: Record<string, string>; onChange: (env: Record<string, string>) => void }) {
  const [text, setText] = useState(() =>
    Object.entries(env)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n"),
  );
  return (
    <label className="field">
      <span>Environment variables for agents</span>
      <textarea
        rows={4}
        spellCheck={false}
        value={text}
        placeholder={"STRIPE_TEST_KEY=sk_test_…\nDATABASE_URL=postgres://localhost/dev"}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseLines(e.target.value));
        }}
      />
      <small>
        One KEY=value per line, given to every agent's Claude Code process (test keys, local services). Saved values show as {SECRET_MASK};
        leave them to keep them. Stored in .cubicle/config.json, which git ignores.
      </small>
    </label>
  );
}

/** Hiring a checker (the QA tester or the reviewer): they see every build before it reaches you. */
function CheckerEditor({
  value,
  onChange,
  hire,
  tag,
  who,
  help,
}: {
  value: Settings["qa"];
  onChange: (value: Settings["qa"]) => void;
  hire: string;
  tag: string;
  who: string;
  help: string;
}) {
  return (
    <div className="qa-editor">
      <label className="field field-check">
        <input type="checkbox" checked={value.enabled} onChange={(e) => onChange({ ...value, enabled: e.target.checked })} />
        <span>{hire}</span>
        <small>{help}</small>
      </label>
      {value.enabled && (
        <div className="team-row qa-row">
          <input value={value.name} maxLength={16} onChange={(e) => onChange({ ...value, name: e.target.value })} aria-label={`${who}'s name`} />
          <span className={`qa-role role-${tag.toLowerCase()}`}>{tag}</span>
          <select
            value={value.model ?? ""}
            onChange={(e) => onChange({ ...value, model: e.target.value || undefined })}
            aria-label={`${who}'s model`}
          >
            {MODELS.map((model) => (
              <option key={model} value={model}>
                {model || "Team model"}
              </option>
            ))}
          </select>
          <span />
        </div>
      )}
    </div>
  );
}

/**
 * The sandbox: on or off, and the websites agents' commands may reach. The
 * list is edited as text and cleaned as you type, keeping the line you're on.
 */
function SandboxFields({ sandbox, onChange }: { sandbox: Settings["sandbox"]; onChange: (sandbox: Settings["sandbox"]) => void }) {
  const [text, setText] = useState(sandbox.allowedDomains.join("\n"));
  return (
    <>
      <label className="field field-check">
        <input type="checkbox" checked={sandbox.enabled} onChange={(e) => onChange({ ...sandbox, enabled: e.target.checked })} />
        <span>Run agents' commands in a sandbox</span>
        <small>
          Commands (and the scripts they start) can write only in the agent's own folder, can't read your SSH or cloud keys, and reach only
          the websites below. When one needs another site, the agent asks you here.
        </small>
      </label>
      {sandbox.enabled && (
        <label className="field">
          <span>Websites agents' commands can reach</span>
          <textarea
            rows={4}
            value={text}
            placeholder={"registry.npmjs.org\n*.example.com"}
            onChange={(e) => {
              setText(e.target.value);
              onChange({
                ...sandbox,
                allowedDomains: linesOf(e.target.value.toLowerCase()),
              });
            }}
          />
          <small>One per line. *.example.com covers all of example.com's subdomains. Package registries are here to start, so installs work.</small>
        </label>
      )}
    </>
  );
}
