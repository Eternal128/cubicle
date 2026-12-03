// "Why should I merge this?": one screen with the whole case for a pull
// request. The plan, each acceptance line, QA, each auditor and the cost.
// Read-only: merging happens on GitHub. Loaded on demand, with its own styles.
import { useEffect, useRef } from "react";
import type { ActionItem, Task } from "../../shared/types.js";
import { type AuditCase, mergeCase, type QaCase } from "../data/merge-case.js";
import { Icon } from "../ui/Icon.js";
import "./merge-case.css";

const MARK = { met: "✓", unmet: "✗", unanswered: "○" } as const;

export function MergeCase({ task, actionItems, onClose }: { task: Task; actionItems: ActionItem[]; onClose: () => void }) {
  const c = mergeCase(task, actionItems);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  // Where the press began: a drag that selects text and ends on the backdrop isn't a backdrop click.
  const pressedOn = useRef<EventTarget | null>(null);
  const closeLatest = useRef(onClose);
  closeLatest.current = onClose;

  // A native modal dialog keeps focus inside. While it's open, keys stay here:
  // the app's shortcuts (and its Escape, which leaves the board) don't fire.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = dialog.current;
    el?.showModal();
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key !== "Escape") return;
      e.preventDefault();
      closeLatest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      el?.close();
      // The card may have moved on (merged) and taken its button with it.
      if (opener?.isConnected) opener.focus();
      else document.getElementById("rail-tab-board")?.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="modal merge-case"
      aria-labelledby="merge-case-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A click on the dialog element itself is a click on the backdrop: the content covers the rest.
      onMouseDown={(e) => (pressedOn.current = e.target)}
      onClick={(e) => e.target === e.currentTarget && pressedOn.current === e.currentTarget && onClose()}
    >
      <div className="merge-case-body">
        <header className="section-head">
          <div>
            <h2 id="merge-case-title">Why should I merge this?</h2>
            <p className="merge-case-task">{task.title}</p>
          </div>
          <button ref={close} className="icon-btn" onClick={onClose} aria-label="Close (Esc)">
            <Icon name="x" />
          </button>
        </header>
        <p className="merge-case-meta">
          {/* Always there, so screen readers announce the text when it appears. */}
          <span role="status">{task.status !== "review" ? "This task is no longer waiting for your review. " : ""}</span>
          {task.prUrl && (
            <a className="link" href={task.prUrl} target="_blank" rel="noreferrer">
              Read the diff and merge on GitHub <Icon name="arrow-up-right" />
            </a>
          )}
        </p>

        <section aria-labelledby="mc-plan">
          <h3 id="mc-plan">The plan</h3>
          {c.noSpec ? (
            <p className="muted">{c.noSpec}</p>
          ) : (
            <>
              <p>{c.goal}</p>
              <p className="muted small">{c.risk}</p>
              <ol className="mc-criteria" aria-label="Acceptance criteria">
                {c.criteria.map((a) => (
                  <li key={a.number} className={`mc-${a.state}`}>
                    <span className="mc-mark" aria-hidden="true">
                      {MARK[a.state]}
                    </span>
                    <div>
                      <p>{a.text}</p>
                      <p className="mc-evidence">
                        <strong className="mc-verdict">{a.verdict}.</strong> {a.evidence}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              {c.edgeCases.length > 0 && (
                <p className="muted small">
                  <strong>Edge cases asked for:</strong> {c.edgeCases.join("; ")}
                </p>
              )}
            </>
          )}
        </section>

        <Qa qa={c.qa} />

        <section aria-labelledby="mc-audits">
          <h3 id="mc-audits">What each auditor said</h3>
          {c.audits.map((a) => (
            <Audit key={a.gate} audit={a} />
          ))}
        </section>

        <section aria-labelledby="mc-cost">
          <h3 id="mc-cost">Cost</h3>
          <p>
            <strong>{c.cost.total}</strong>
          </p>
          {c.cost.roles.length > 0 ? (
            <dl className="mc-facts">
              {c.cost.roles.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>{r.amount}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="muted small">No split by role is recorded.</p>
          )}
          {c.cost.note && <p className="muted small">{c.cost.note}</p>}
          <p className="muted small">Planning by the lead isn't counted here.</p>
        </section>
      </div>
    </dialog>
  );
}

function Qa({ qa }: { qa: QaCase }) {
  const r = qa.result;
  return (
    <section aria-labelledby="mc-qa">
      <h3 id="mc-qa">What QA ran</h3>
      {qa.status && <p className="muted small">Check: {qa.status}</p>}
      {qa.message && <p className="muted">{qa.message}</p>}
      {r && (
        <>
          <p>
            <strong>{r.verdict}.</strong> {r.verification}
          </p>
          <dl className="mc-facts">
            <div>
              <dt>Command</dt>
              <dd>
                <code>{r.command}</code>
              </dd>
            </div>
            <div>
              <dt>Exit code</dt>
              <dd>{r.exitCode}</dd>
            </div>
            <div>
              <dt>Tests added</dt>
              <dd>{r.testsAdded.length > 0 ? r.testsAdded.join(", ") : "None"}</dd>
            </div>
            <div>
              <dt>Failures</dt>
              <dd>
                {r.failures.length === 0 ? (
                  "None reported"
                ) : (
                  <ul>
                    {r.failures.map((f, i) => (
                      <li key={`${f.test}:${i}`}>
                        <strong>{f.test}</strong>: {f.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          </dl>
          {r.notes && <p className="muted small">QA's notes: {r.notes}</p>}
        </>
      )}
    </section>
  );
}

function Audit({ audit }: { audit: AuditCase }) {
  return (
    <div className="mc-audit">
      <h4>{audit.label}</h4>
      {audit.status && <p className="muted small">Check: {audit.status}</p>}
      {audit.message && <p className="muted">{audit.message}</p>}
      {audit.verdict && (
        <>
          <p>
            <strong>{audit.verdict}.</strong> {audit.summary ?? "No summary given."}
          </p>
          <p className="muted small">Findings: {audit.counts}</p>
        </>
      )}
      {audit.findings.length > 0 && (
        <ul>
          {audit.findings.map((f, i) => (
            <li key={i}>
              <span className={`sev sev-${f.severity}`}>{f.severity}</span>{" "}
              <code>
                {f.file}
                {f.line ? `:${f.line}` : ""}
              </code>{" "}
              {f.issue}
            </li>
          ))}
        </ul>
      )}
      {audit.yourPart.map((line) => (
        <p key={line} className="mc-yours">
          {line}
        </p>
      ))}
    </div>
  );
}
