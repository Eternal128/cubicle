// The debrief card: what happened while you were away, in one screen. What
// merged, what's waiting for you, what each agent did and what it cost.
// Loaded on demand, with its own styles, so the office never pays for it up front.
import { useEffect, useRef, type ReactNode } from "react";
import type { TeamState } from "../../shared/types.js";
import { awayFor, debrief, firstLine, type Debrief, type Visit } from "../data/debrief.js";
import { agentColor } from "../office/colors.js";
import { Icon } from "../ui/Icon.js";
import { clock, spend } from "../ui/time.js";
import "./debrief.css";

const MAX_ROWS = 5;

export function DebriefCard({
  state,
  visit,
  automatic,
  onClose,
  onOpenBoard,
}: {
  state: TeamState;
  /** Counted from here. */
  visit: Visit;
  automatic: boolean;
  onClose: () => void;
  onOpenBoard: () => void;
}) {
  // Worked out live: while it's open, what the team does next shows up in it.
  const d = debrief(state, visit, Date.now());
  const { agents, running } = state;
  const doneRef = useRef<HTMLButtonElement>(null);
  useEffect(() => doneRef.current?.focus(), []);
  const lead = agents.find((a) => a.role === "lead");
  const name = (id: string) => agents.find((a) => a.id === id)?.name ?? id;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal debrief" role="dialog" aria-modal="true" aria-labelledby="debrief-title" onClick={(e) => e.stopPropagation()}>
        <header className="section-head">
          <div>
            <h2 id="debrief-title">{automatic ? "While you were away" : "Since you last caught up"}</h2>
            <p className="muted small debrief-when">
              {awayFor(d.now - d.since)} · since {since(d)}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close (Esc)">
            <Icon name="x" />
          </button>
        </header>

        <dl className="debrief-stats">
          <Stat label="Merged" value={String(d.merged.length)} />
          <Stat label="Ready for you" value={String(d.ready.length)} note={d.newlyReady > 0 && d.newlyReady < d.ready.length ? `${d.newlyReady} new` : undefined} strong={d.ready.length > 0} />
          <Stat label="Questions" value={String(d.questions.length)} strong={d.questions.length > 0} />
          <Stat label="Spent" value={spend(d.spentUsd, d.spentUnknown)} />
        </dl>

        {d.quiet ? (
          <p className="debrief-quiet">Nothing new since {since(d)}. {running ? "The team is on and waiting for work." : "The team is stopped."}</p>
        ) : (
          <>
            {d.fromLead && lead && (
              <blockquote className="debrief-lead">
                <span className="who">
                  <span className="chip-dot" style={{ background: agentColor(lead.name) }} />
                  {lead.name}
                </span>
                <p>{firstLine(d.fromLead.text, 280)}</p>
              </blockquote>
            )}

            {d.problems.length > 0 && (
              <p className="debrief-problem" role="status">
                {list(d.problems)} hit a problem. Open {d.problems.length === 1 ? "their desk" : "their desks"} to see what happened.
              </p>
            )}

            {d.questions.length > 0 && (
              <Section title="Waiting for your answer">
                {d.questions.slice(0, MAX_ROWS).map((q) => (
                  <li key={q.id}>
                    <strong>{name(q.agentId)}:</strong> {firstLine(q.question)}
                  </li>
                ))}
              </Section>
            )}

            {d.ready.length > 0 && (
              <Section title="Ready for you to merge">
                {d.ready.slice(0, MAX_ROWS).map((t) => (
                  <li key={t.id}>
                    {t.title}
                    {t.prUrl && (
                      <a href={t.prUrl} target="_blank" rel="noreferrer" className="debrief-pr">
                        PR #{t.prUrl.split("/").pop()} <Icon name="arrow-up-right" />
                      </a>
                    )}
                  </li>
                ))}
              </Section>
            )}

            {d.merged.length > 0 && (
              <Section title="Merged">
                {d.merged.slice(0, MAX_ROWS).map((t) => (
                  <li key={t.id}>{t.title}</li>
                ))}
              </Section>
            )}

            {d.agents.length > 0 && (
              <Section title="The team">
                {d.agents.map((a) => (
                  <li key={a.id} className="debrief-agent">
                    <span className="who">
                      <span className="chip-dot" style={{ background: agentColor(a.name) }} />
                      {a.name}
                    </span>
                    <span className="muted small">
                      {a.turns === 1 ? "1 turn" : `${a.turns} turns`} · {spend(a.spentUsd, a.unknown)}
                    </span>
                    {a.lastSaid && <span className="debrief-said">{firstLine(a.lastSaid)}</span>}
                  </li>
                ))}
              </Section>
            )}
          </>
        )}

        <footer className="debrief-actions">
          {d.ready.length > 0 && (
            <button className="btn" onClick={onOpenBoard}>
              Open the board
            </button>
          )}
          <button ref={doneRef} className="btn primary" onClick={onClose}>
            Got it
          </button>
        </footer>
      </section>
    </div>
  );
}

function Stat({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div className={strong ? "strong" : undefined}>
      <dt>{label}</dt>
      <dd>
        {value}
        {note && <span className="muted small"> {note}</span>}
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="debrief-section">
      <h3>{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function list(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "14:05", or "Mon 30 Nov, 14:05" when it was a day or more ago. */
function since(d: Debrief): string {
  if (d.now - d.since < 24 * 60 * 60_000) return clock(d.since);
  return `${new Date(d.since).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, ${clock(d.since)}`;
}

