// A task's diff, with a comment box on every changed line. Comments go to the
// builder; they aren't posted to GitHub. Loaded on demand, with its own styles.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Task, TaskDiff } from "../../shared/types.js";
import { api } from "../data/client.js";
import { Icon } from "../ui/Icon.js";
import { commentText, type DiffLine, parseDiff } from "./diff-lines.js";
import "./diff.css";

const MARK = { add: "+", del: "-", context: " " } as const;

export function DiffViewer({ task, onClose }: { task: Task; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [diff, setDiff] = useState<TaskDiff | string | null>(null);
  const files = useMemo(() => (diff && typeof diff !== "string" ? parseDiff(diff.patch) : []), [diff]);
  // One live region for every line's result: a region per line would be thousands on a long diff.
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  // A native modal dialog keeps focus inside, closes on Esc and gives focus back.
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  useEffect(() => void api.diff(task.id).then(setDiff), [task.id]);

  return (
    // Keys stay here: the office's shortcuts (and its Esc) are for the office.
    <dialog ref={ref} className="diff-dialog" aria-labelledby="diff-title" onClose={onClose} onKeyDown={(e) => e.stopPropagation()}>
      <header className="section-head">
        <h2 id="diff-title">Diff: {task.title}</h2>
        <button className="icon-btn" onClick={() => ref.current?.close()} aria-label="Close the diff (Esc)">
          <Icon name="x" />
        </button>
      </header>
      <p className="muted small">Pick a changed line to comment on it. Your comment goes to the builder, not to GitHub.</p>
      {diff === null && <p role="status">Loading the diff…</p>}
      {typeof diff === "string" && <p className="error">{diff}</p>}
      {diff && typeof diff !== "string" && (
        <>
          {diff.cut && <p className="diff-cut">This diff is too long to show in full, so it was cut. Read the rest on the branch.</p>}
          {files.length === 0 && <p>{diff.cut ? "The summary alone fills the space, so no lines can be shown. Read the diff on the branch." : "No changes yet."}</p>}
          {files.map((file) => (
            <section key={file.path} className="diff-file" aria-label={file.path}>
              <h3>{file.path}</h3>
              <ol>
                {file.lines.map((line, i) => (
                  <Line key={i} taskId={task.id} path={file.path} line={line} onResult={setResult} />
                ))}
              </ol>
            </section>
          ))}
        </>
      )}
      <p role="status" className={`diff-result small${result && !result.ok ? " error" : ""}`}>
        {result?.text}
      </p>
    </dialog>
  );
}

function Line({
  taskId,
  path,
  line,
  onResult,
}: {
  taskId: string;
  path: string;
  line: DiffLine;
  onResult: (result: { ok: boolean; text: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  if (line.kind === "hunk" || line.kind === "note") return <li className="diff-line diff-hunk">{line.text}</li>;
  const code = (
    <>
      <span className="diff-no">{line.line}</span>
      <span className="diff-code">
        {MARK[line.kind]}
        {line.text}
      </span>
    </>
  );
  if (line.kind === "context") return <li className="diff-line">{code}</li>;

  const where = `${path} line ${line.line}${line.kind === "del" ? " (removed)" : ""}`;
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const submit = async () => {
    setBusy(true);
    const error = await api.comment(taskId, { path, line: line.line!, body: commentText(line, text) });
    setBusy(false);
    onResult(error ? { ok: false, text: `${where}: ${error}` } : { ok: true, text: `Comment on ${where} sent to the builder. If they're busy, they get it when they're free.` });
    if (error) return;
    setText("");
    close();
  };

  return (
    <li>
      <button
        ref={button}
        type="button"
        className={`diff-line diff-${line.kind}`}
        aria-expanded={open}
        aria-label={`${line.kind === "add" ? "Added" : "Removed"}, line ${line.line}: ${line.text}. Comment`}
        onClick={() => setOpen(!open)}
      >
        {code}
      </button>
      {open && (
        <form
          className="diff-comment"
          // Esc in the comment box closes the box, not the whole diff, and keeps what you typed.
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            close();
          }}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label>
            Comment on {where}
            <textarea autoFocus required rows={3} maxLength={1300} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <span className="diff-actions">
            <button className="btn small primary" disabled={busy || !text.trim()}>
              {busy ? "Sending…" : "Send comment"}
            </button>
            <button type="button" className="btn small" onClick={close}>
              Cancel
            </button>
          </span>
        </form>
      )}
    </li>
  );
}
