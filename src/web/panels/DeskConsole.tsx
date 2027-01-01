// A console next to each agent: run a command in their desk (a worker's
// worktree, or the repo for the lead) and watch the output. Dev-server
// addresses in the output become links.
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Agent } from "../../shared/types.js";
import { api, type ConsoleRun, HOSTED_DEMO } from "../data/client.js";
import { useFollow } from "../ui/follow.js";

const POLL_MS = 400;
const MAX_WAIT_MS = 5_000;
/** One missed answer is nothing to report; this many in a row is. */
const REPORT_AFTER = 3;

/** How long until the next read after `failures` reads in a row without an answer. */
export function pollDelay(failures: number): number {
  return Math.min(MAX_WAIT_MS, POLL_MS * 2 ** failures);
}

/** The command to show when a console opens: the newest one still running, so it can be watched and stopped. */
export function stillRunning(runs: ConsoleRun[] | null): ConsoleRun | undefined {
  return runs?.findLast((r) => !r.done);
}

const LOCAL_URL = /(https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{2,5})?(?:\/[^\s"'<>)]*)?)/g;

export function DeskConsole({ agent }: { agent: Agent }) {
  const [command, setCommand] = useState("");
  const [run, setRun] = useState<ConsoleRun | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const cursor = useRef(0);
  const outRef = useRef<HTMLPreElement>(null);

  const show = (next: ConsoleRun) => {
    cursor.current = 0;
    setLines([`$ ${next.command}`]);
    setRun(next);
  };
  const shown = useRef(run);
  shown.current = run;
  /** A command outlives the drawer it was started in: pick it up again, unless one is already on show. */
  const pickUp = async () => {
    const running = stillRunning(await api.consoleList(agent.id));
    if (running && (!shown.current || shown.current.done)) show(running);
  };
  const latestPickUp = useRef(pickUp);
  latestPickUp.current = pickUp;
  useEffect(() => void latestPickUp.current(), []);

  // Poll for output while the command runs.
  useEffect(() => {
    if (!run) return;
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const chunk = await api.consoleRead(run.id, cursor.current);
      if (stopped) return;
      if (chunk === "gone") {
        setError("Cubicle restarted, so it no longer has this command's output.");
        return setRun(null);
      }
      if (!chunk) {
        failures++;
        if (failures === REPORT_AFTER) setError("Can't reach Cubicle for this command's output. Still trying…");
        timer = setTimeout(() => void tick(), pollDelay(failures));
        return;
      }
      if (failures >= REPORT_AFTER) setError(null);
      failures = 0;
      cursor.current = chunk.next;
      if (chunk.lines.length > 0) setLines((old) => [...old, ...chunk.lines].slice(-2000));
      if (chunk.done) setRun((r) => (r && r.id === run.id ? { ...r, done: true, exitCode: chunk.exitCode } : r));
      else timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [run?.id]);

  // A new array with every chunk, even at the 2,000-line cap. A command's first line: you just ran it.
  const onScroll = useFollow(outRef, lines, lines.length === 1);

  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!command.trim()) return;
    const result = await api.consoleStart(agent.id, command.trim());
    setError(typeof result === "string" ? result : null);
    // Refused because too many are running: show one, so there's a Stop.
    if (typeof result === "string") return pickUp();
    show(result);
  };

  const where = agent.role === "lead" ? "the repo" : agent.branch ? `${agent.name}'s desk (${agent.branch})` : "the repo";
  return (
    <section className="console" aria-label={`Console in ${where}`}>
      <form className="console-form" onSubmit={start}>
        <label className="sr-only" htmlFor="console-command">
          Command to run in {where}
        </label>
        <span className="console-prompt" aria-hidden="true">
          $
        </span>
        <input
          id="console-command"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder={HOSTED_DEMO ? "git status, npm test…" : `Run in ${where}…`}
          autoComplete="off"
          spellCheck={false}
          maxLength={2000}
        />
        {run && !run.done ? (
          <button type="button" className="btn small" onClick={async () => setError(await api.consoleStop(run.id))}>
            Stop
          </button>
        ) : (
          <button className="btn small primary" disabled={!command.trim()}>
            Run
          </button>
        )}
      </form>
      <div role="status">{error && <p className="error small">{error}</p>}</div>
      {lines.length > 0 && (
        <pre className="console-out" ref={outRef} onScroll={onScroll} aria-live="polite">
          {lines.map((line, i) => (
            <span key={i}>
              {linkify(line)}
              {"\n"}
            </span>
          ))}
          {run?.done && (
            <span className={run.exitCode === 0 ? "console-ok" : "console-bad"}>
              {run.exitCode === 0 ? "✓ done" : `✗ exited with ${run.exitCode ?? "a signal"}`}
            </span>
          )}
        </pre>
      )}
    </section>
  );
}

function linkify(line: string) {
  const parts = line.split(LOCAL_URL);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
}
