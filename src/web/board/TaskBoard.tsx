import { lazy, Suspense, useState } from "react";
import { AGENT_SKILLS } from "../../shared/agent-skills.js";
import { GATE_ORDER } from "../../shared/checkers.js";
import type { Agent, CheckGate, CodeReview, Task } from "../../shared/types.js";
import { TASK_COLUMNS } from "../../shared/types.js";
import { api } from "../data/client.js";
import { agentColor } from "../office/colors.js";
import { timeAgo } from "../ui/time.js";
import { ErrorBoundary } from "../ui/ErrorBoundary.js";
import { Icon } from "../ui/Icon.js";

const DiffViewer = lazy(() => import("./DiffViewer.js").then((m) => ({ default: m.DiffViewer })));

export function TaskBoard({
  tasks,
  agents,
  onSelectAgent,
  onWhyMerge,
  onClose,
  readOnly = false,
}: {
  tasks: Task[];
  agents: Agent[];
  onSelectAgent: (id: string) => void;
  onWhyMerge: (taskId: string) => void;
  onClose?: () => void;
  /** Replay: the board as it was, with nothing that acts on the live team. */
  readOnly?: boolean;
}) {
  // Held here, not on the card: a comment moves the card to another column while the diff is open.
  const [diffId, setDiffId] = useState<string | null>(null);
  const [syncProblem, setSyncProblem] = useState<string | null>(null);
  const diffTask = tasks.find((t) => t.id === diffId);
  return (
    <section className="board" aria-labelledby="board-title">
      <header className="section-head">
        <h2 id="board-title">Task board</h2>
        <span className="board-actions">
          <span className="muted">Spec → build → checks → you</span>
          {!readOnly && tasks.some((t) => (t.status === "review" || t.status === "checks") && t.prUrl) && <CheckPrsButton onDone={setSyncProblem} />}
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close the task board (Esc)">
              <Icon name="x" />
            </button>
          )}
        </span>
      </header>
      {/* Always there, so screen readers announce the text when it appears. */}
      <span role="status" className="error small">
        {syncProblem}
      </span>
      <div className="columns" style={{ gridTemplateColumns: columnSizes(tasks) }}>
        {TASK_COLUMNS.map((col) => {
          const items = tasks.filter((t) => t.status === col.status).sort((a, b) => b.updatedAt - a.updatedAt);
          return (
            <div
              key={col.status}
              className={`column col-${col.status}${items.length === 0 ? " column-empty" : ""}`}
              aria-label={`${col.label}: ${items.length}`}
            >
              <div className="column-head" title={col.hint}>
                <span className="dot" />
                {col.label}
                <span className="count">{items.length}</span>
              </div>
              <ol className="cards">
                {items.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    tasks={tasks}
                    agent={agents.find((a) => a.id === task.assigneeId)}
                    onSelectAgent={onSelectAgent}
                    onWhyMerge={onWhyMerge}
                    onDiff={setDiffId}
                    readOnly={readOnly}
                  />
                ))}
                {items.length === 0 && <li className="empty-col">Nothing here</li>}
              </ol>
            </div>
          );
        })}
      </div>
      {diffTask && (
        <Suspense fallback={null}>
          <ErrorBoundary as="window" onClose={() => setDiffId(null)}>
            <DiffViewer task={diffTask} onClose={() => setDiffId(null)} />
          </ErrorBoundary>
        </Suspense>
      )}
    </section>
  );
}

/** Merged PRs are noticed every minute; this checks right away. */
function CheckPrsButton({ onDone }: { onDone: (problem: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn small"
      disabled={busy}
      title="Ask GitHub now whether any pull request was merged or closed"
      onClick={async () => {
        setBusy(true);
        onDone(await api.syncPullRequests());
        setBusy(false);
      }}
    >
      {busy ? "Checking…" : "Check PRs"}
    </button>
  );
}

function TaskCard({
  task,
  tasks,
  agent,
  onSelectAgent,
  onWhyMerge,
  onDiff,
  readOnly = false,
}: {
  task: Task;
  tasks: Task[];
  agent: Agent | undefined;
  onSelectAgent: (id: string) => void;
  onWhyMerge: (taskId: string) => void;
  onDiff: (taskId: string) => void;
  readOnly?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const prNumber = task.prUrl ? /\/pull\/(\d+)/.exec(task.prUrl)?.[1] : null;
  const waitsFor = (task.dependsOn ?? []).map((id) => tasks.find((t) => t.id === id)).filter((t) => t && t.status !== "done");
  const ticket = task.partOf ? tasks.find((t) => t.id === task.partOf) : undefined;
  const parts = task.ticket ? tasks.filter((t) => t.partOf === task.id) : [];

  return (
    <li className={`card${task.pr?.ready ? " card-ready" : ""}`}>
      <p className="card-title">{task.title}</p>
      {task.ticket && (
        <p className="card-ticket">
          Ticket: {parts.length === 0 ? "parts not planned yet" : `${parts.filter((p) => p.status === "done").length} of ${parts.length} parts in`}, one PR
        </p>
      )}
      {ticket && <p className="card-ticket">Part of "{ticket.title}"</p>}
      {task.issue && <p className="card-issue">Closes issue #{task.issue}</p>}
      {task.note && <p className="card-note">{task.note}</p>}
      {waitsFor.length > 0 && <p className="card-waits">Waits for {waitsFor.map((t) => `"${t!.title}"`).join(", ")}</p>}
      {task.spec && <SpecSummary task={task} />}
      {task.checks && task.checks.length > 0 && <Checks checks={task.checks} />}
      {task.status === "review" && task.pr && <PrBadges pr={task.pr} />}
      {task.status === "review" &&
        task.pr?.outside?.map((c) => (
          <p key={c.name} className="card-waits">
            {c.name} check failed for a reason outside the code: {c.reason}
          </p>
        ))}
      {task.status === "review" && task.prUrl && (
        <p className="card-why">
          <button className="btn small" aria-haspopup="dialog" aria-label={`Why merge? ${task.title}`} onClick={() => onWhyMerge(task.id)}>
            Why merge?
          </button>
        </p>
      )}
      <div className="card-meta">
        {agent ? (
          <button className="chip" onClick={() => onSelectAgent(agent.id)} title={`Open ${agent.name}'s activity`}>
            <span className="chip-dot" style={{ background: agentColor(agent.name) }} />
            {agent.name}
          </button>
        ) : (
          <span className="chip ghost">Unassigned</span>
        )}
        {task.branch && <code className="branch">{task.branch}</code>}
      </div>
      <div className="card-foot">
        <span className="muted small">{timeAgo(task.updatedAt)}</span>
        {task.prUrl && (
          <a className="link" href={task.prUrl} target="_blank" rel="noreferrer">
            {prNumber ? `PR #${prNumber}` : "Open PR"} <Icon name="arrow-up-right" />
          </a>
        )}
        {/* Not while replaying: the diff and its comments are the live branch's, not this moment's. */}
        {!readOnly && task.branch && (task.status === "review" || task.status === "checks") && (
          <button className="btn small" onClick={() => onDiff(task.id)} aria-label={`Diff of ${task.title}`}>
            Diff
          </button>
        )}
        {!readOnly && task.status === "review" && !prNumber && (
          <button
            className="btn small"
            onClick={async () => setError(await api.markDone(task.id))}
            title="You've reviewed and merged the branch yourself"
          >
            Mark done
          </button>
        )}
      </div>
      {error && <p className="error small">{error}</p>}
    </li>
  );
}

/** A PR's health at a glance: ready, or what's in the way. */
function PrBadges({ pr }: { pr: NonNullable<Task["pr"]> }) {
  if (pr.ready)
    return (
      <p className="pr-badges">
        <span className="badge badge-ready">Ready to merge</span>
      </p>
    );
  return (
    <p className="pr-badges">
      {pr.conflicts && <span className="badge badge-bad">Merge conflicts</span>}
      {pr.checks === "failing" && (
        <span className="badge badge-bad" title={pr.failing.join(", ")}>
          CI failing
        </span>
      )}
      {pr.checks === "pending" && <span className="badge">CI running</span>}
      {pr.review === "changes_requested" && <span className="badge badge-bad">Changes requested</span>}
      {pr.review === "pending" && <span className="badge">Awaiting review</span>}
    </p>
  );
}

/** Risk, how many acceptance criteria are met, and the spec itself (open it to read). */
function SpecSummary({ task }: { task: Task }) {
  const spec = task.spec!;
  const answers = new Map((task.build?.criteria ?? []).map((c) => [c.criterion, c]));
  const met = task.build ? task.build.criteria.filter((c) => c.met).length : null;
  return (
    <details className="spec">
      <summary>
        <span
          className={`risk risk-${spec.risk}`}
          title={spec.raisedBecause ?? (spec.risk === "high" ? "High risk: gets every check" : "Low risk")}
        >
          {spec.risk === "high" ? "High risk" : "Low risk"}
          {spec.raisedBecause ? " ↑" : ""}
        </span>
        <span className="spec-count">{met === null ? `${spec.acceptance.length} criteria` : `${met}/${spec.acceptance.length} met`}</span>
      </summary>
      <div className="spec-body">
        <p className="spec-goal">{spec.goal}</p>
        {spec.raisedBecause && <p className="spec-raised">{spec.raisedBecause}</p>}
        <ol className="spec-criteria">
          {spec.acceptance.map((a, i) => {
            const answer = answers.get(i + 1);
            return (
              <li key={i} className={answer ? (answer.met ? "met" : "unmet") : ""}>
                <span className="crit-mark" aria-label={answer ? (answer.met ? "Met" : "Not met") : "Not answered yet"}>
                  {answer ? (answer.met ? "✓" : "✗") : "○"}
                </span>
                <span>
                  {a}
                  {answer && <span className="crit-evidence">{answer.evidence}</span>}
                </span>
              </li>
            );
          })}
        </ol>
        {spec.edgeCases.length > 0 && (
          <p className="spec-edges">
            <strong>Edge cases:</strong> {spec.edgeCases.join("; ")}
          </p>
        )}
        {spec.skills && spec.skills.length > 0 && (
          <p className="spec-edges spec-skills">
            <strong>Skills picked:</strong> {spec.skills.map((s) => AGENT_SKILLS[s]?.title ?? s).join(", ")}
          </p>
        )}
        {task.qa && <QaLine qa={task.qa} />}
        {GATE_ORDER.map((gate) => {
          const review = gate === "qa" ? undefined : task.reviews?.[gate];
          return review ? <ReviewLine key={gate} label={CHECK_LABEL[gate]} review={review} /> : null;
        })}
        {task.build && (
          <p className="spec-tested">
            <strong>Tested:</strong>{" "}
            {task.build.tested.commands.length > 0
              ? task.build.tested.commands.map((c) => <code key={c}>{c}</code>)
              : task.build.tested.skipReason}
          </p>
        )}
        {task.costUsd !== undefined && (
          <p className="spec-tested">
            <strong>Cost:</strong> ${task.costUsd.toFixed(2)} over {task.turns ?? 0} turn{task.turns === 1 ? "" : "s"}, builder and checks
          </p>
        )}
        {/* With a PR, this is a comment on it. Without one, copy it into the PR you open yourself. */}
        {task.evidence && !/\/pull\/\d+/.test(task.prUrl ?? "") && <CopyEvidence text={task.evidence} />}
      </div>
    </details>
  );
}

/** What Cubicle checked, as Markdown to paste into a pull request opened by hand. */
function CopyEvidence({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <p className="spec-tested">
      <button
        type="button"
        className="btn small"
        title="The plan, each check and the cost, as Markdown for your pull request"
        onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true))}
      >
        Copy what Cubicle checked
      </button>{" "}
      <span role="status" className="muted small">
        {copied ? "Copied" : ""}
      </span>
    </p>
  );
}

const CHECK_MARK: Record<NonNullable<Task["checks"]>[number]["status"], string> = {
  skipped: "–",
  pending: "…",
  running: "●",
  passed: "✓",
  failed: "✗",
};
const CHECK_LABEL: Record<CheckGate, string> = {
  qa: "QA",
  security: "Security",
  accessibility: "Accessibility",
  performance: "Performance",
  review: "Review",
};

/** The checks after building: QA, security (high risk) and review, each with its state. */
function Checks({ checks }: { checks: NonNullable<Task["checks"]> }) {
  return (
    <p className="checks-row" aria-label="Checks">
      {checks.map((c) => (
        <span
          key={c.gate}
          className={`check-chip c-${c.status}`}
          title={
            c.status === "skipped"
              ? `${CHECK_LABEL[c.gate]}: skipped, nobody hired for it yet`
              : `${CHECK_LABEL[c.gate]}: ${c.status}${c.note ? `. ${c.note}` : ""}`
          }
        >
          <span aria-hidden="true">{CHECK_MARK[c.status]}</span> {CHECK_LABEL[c.gate]}
        </span>
      ))}
    </p>
  );
}

/** Columns with cards get the room; empty ones shrink to a slim rail, so seven fit without squashing cards. */
export function columnSizes(tasks: Pick<Task, "status">[]): string {
  return TASK_COLUMNS.map((col) => (tasks.some((t) => t.status === col.status) ? "minmax(200px, 1fr)" : "minmax(96px, 108px)")).join(" ");
}

/** QA's last word on the task, and whether Cubicle checked it itself. */
function QaLine({ qa }: { qa: NonNullable<Task["qa"]> }) {
  return (
    <div className={`qa-line ${qa.passed ? "qa-pass" : "qa-fail"}`}>
      <strong>QA:</strong> <span className="qa-verdict">{qa.passed ? "✓ passed" : "✗ found problems"}</span>
      {qa.verified ? (
        <span className="muted">
          {" "}
          · Cubicle ran <code>{qa.command}</code> (exit {qa.exitCode})
        </span>
      ) : (
        <span className="muted"> · not verified: no test command known</span>
      )}
      {qa.testsAdded.length > 0 && (
        <span className="muted">
          {" "}
          · {qa.testsAdded.length} test file{qa.testsAdded.length === 1 ? "" : "s"} added
        </span>
      )}
      {!qa.passed && qa.failures.length > 0 && (
        <ul className="qa-failures">
          {qa.failures.map((f) => (
            <li key={f.test}>
              <strong>{f.test}</strong>: {f.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A reviewer's or auditor's last word: the verdict, what must change, and what's only a suggestion. */
function ReviewLine({ label, review }: { label: string; review: CodeReview }) {
  const blocking = review.findings.filter((f) => f.severity === "critical" || f.severity === "required");
  const suggestions = review.findings.length - blocking.length;
  const shown = review.approved ? review.findings : blocking;
  return (
    <div className={`qa-line ${review.approved ? "qa-pass" : "qa-fail"}`}>
      <strong>{label}:</strong> <span className="qa-verdict">{review.approved ? "✓ approved" : "✗ changes requested"}</span>
      {review.approved && review.changesAsked > 0 && (
        <span className="muted">
          {" "}
          · after {review.changesAsked} round{review.changesAsked === 1 ? "" : "s"} of changes
        </span>
      )}
      {review.approved && suggestions > 0 && (
        <span className="muted">
          {" "}
          · {suggestions} suggestion{suggestions === 1 ? "" : "s"}
        </span>
      )}
      <span className="review-summary">{review.summary}</span>
      {shown.length > 0 && (
        <ul className="review-findings">
          {shown.map((f, i) => (
            <li key={`${f.file}:${f.line ?? 0}:${i}`}>
              <span className={`sev sev-${f.severity}`}>{f.severity}</span>{" "}
              <code>
                <BreakablePath path={f.file} />
                {f.line ? `:${f.line}` : ""}
              </code>{" "}
              {f.issue}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A file path that wraps after its slashes, not in the middle of a name. */
function BreakablePath({ path }: { path: string }) {
  const parts = path.split("/");
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && (
            <>
              /<wbr />
            </>
          )}
        </span>
      ))}
    </>
  );
}
