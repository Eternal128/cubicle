// Pick an open GitHub issue and hand it to the lead. Cubicle fetches the
// issue itself and quotes it in the hand-off; the task it becomes closes the
// issue when its pull request merges. Loaded on demand, with its own styles.
import { useEffect, useRef, useState } from "react";
import type { Issue } from "../../shared/types.js";
import { api } from "../data/client.js";
import { Icon } from "../ui/Icon.js";
import "./issue-picker.css";

export function IssuePicker({ leadName, onClose }: { leadName: string; onClose: () => void }) {
  const [issues, setIssues] = useState<Issue[] | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    void api.issues().then((res) => {
      if (!res) setError("Can't reach Cubicle. Is it still running?");
      else setIssues(res.issues);
    });
  }, []);

  const hand = async (n: number) => {
    setBusy(n);
    const err = await api.startIssue(n);
    setBusy(null);
    if (err) setError(err);
    else onClose();
  };

  return (
    <div className="issue-picker" role="dialog" aria-labelledby="issues-title" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}>
      <header className="section-head">
        <h3 id="issues-title">Start from a GitHub issue</h3>
        <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close issues">
          <Icon name="x" />
        </button>
      </header>
      {error && <p className="error small">{error}</p>}
      {issues === undefined && !error && <p className="muted small">Loading open issues…</p>}
      {issues === null && <p className="muted small">This repo isn't on GitHub, or the GitHub CLI isn't signed in (run gh auth login), so there are no issues to pick from.</p>}
      {issues && issues.length === 0 && <p className="muted small">No open issues.</p>}
      {issues && issues.length > 0 && (
        <ul className="issue-list">
          {issues.map((i) => (
            <li key={i.number}>
              <div className="issue-main">
                <span className="issue-num">#{i.number}</span> <span className="issue-title">{i.title}</span>
                {i.labels.length > 0 && (
                  <span className="issue-labels">
                    {i.labels.slice(0, 3).map((l) => (
                      <span key={l} className="issue-label">
                        {l}
                      </span>
                    ))}
                  </span>
                )}
              </div>
              <button className="btn small" onClick={() => void hand(i.number)} disabled={busy !== null} aria-label={`Hand issue #${i.number} to ${leadName}`}>
                {busy === i.number ? "Handing over…" : `Hand to ${leadName}`}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small issue-note">The issue's text goes to {leadName} quoted. Its pull request closes the issue when you merge it.</p>
    </div>
  );
}
