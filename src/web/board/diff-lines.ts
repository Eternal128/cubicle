// Reads a git patch into files and numbered lines, for the diff viewer. Pure,
// so it's unit-tested. Anything before the first `diff --git` (git's --stat
// summary) is skipped.

export interface DiffLine {
  kind: "add" | "del" | "context" | "hunk" | "note";
  text: string;
  /** The line's number in the new file, or in the old one for a removed line. */
  line?: number;
}

export interface DiffFile {
  path: string;
  lines: DiffLine[];
}

export function parseDiff(patch: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | undefined;
  let inHunk = false;
  let oldLine = 1;
  let newLine = 1;
  for (const raw of patch.replace(/\n$/, "").split("\n")) {
    const start = /^diff --git a\/.* b\/(.*)$/.exec(raw);
    if (start) {
      files.push((file = { path: start[1]!, lines: [] }));
      inHunk = false;
      continue;
    }
    if (!file) continue;
    if (raw.startsWith("@@")) {
      const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(raw);
      oldLine = Number(at?.[1] ?? 1);
      newLine = Number(at?.[2] ?? 1);
      inHunk = true;
      file.lines.push({ kind: "hunk", text: raw });
    } else if (!inHunk) {
      // The file's header: only what says something the lines won't.
      if (/^(new file|deleted file|rename |Binary files)/.test(raw)) file.lines.push({ kind: "note", text: raw });
    } else if (raw.startsWith("+")) file.lines.push({ kind: "add", text: raw.slice(1), line: newLine++ });
    else if (raw.startsWith("-")) file.lines.push({ kind: "del", text: raw.slice(1), line: oldLine++ });
    else if (raw.startsWith("\\")) file.lines.push({ kind: "note", text: raw.slice(2) });
    else {
      file.lines.push({ kind: "context", text: raw.slice(1), line: newLine++ });
      oldLine++;
    }
  }
  return files;
}

/** A removed line has no number in the new file, so the comment says which line it means. */
export function commentText(line: Pick<DiffLine, "kind" | "text">, body: string): string {
  if (line.kind !== "del") return body.trim();
  return `(On the removed line "${line.text.trim().slice(0, 120)}", numbered as in the old file.)\n${body.trim()}`;
}
