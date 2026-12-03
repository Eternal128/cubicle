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
    // Every file starts here, whatever its name looks like: a hunk's lines all start with +, - or a space.
    if (raw.startsWith("diff --git ")) {
      files.push((file = { path: headerPath(raw.slice("diff --git ".length)), lines: [] }));
      inHunk = false;
      continue;
    }
    if (!file) continue;
    // The --- and +++ lines name the file exactly; the diff --git line can be ambiguous.
    if (!inHunk && raw.startsWith("+++ ") && raw !== "+++ /dev/null") {
      file.path = stripPrefix(unquote(raw.slice(4)), "b/");
      continue;
    }
    if (!inHunk && raw.startsWith("--- ") && raw !== "--- /dev/null") {
      file.path = stripPrefix(unquote(raw.slice(4)), "a/"); // a deleted file has only this one
      continue;
    }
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

/**
 * The new path from `a/<old> b/<new>`. Used until the --- and +++ lines say it exactly, and
 * kept for files that have none (binary, a pure rename, a mode change).
 */
function headerPath(rest: string): string {
  if (rest.startsWith('"')) {
    // git quotes names with unusual characters: "a/caf\303\251.md" "b/caf\303\251.md"
    const second = rest.lastIndexOf(' "');
    if (second > 0) return stripPrefix(unquote(rest.slice(second + 1)), "b/");
  }
  if (rest.endsWith('"')) {
    const second = rest.lastIndexOf(' "');
    if (second > 0) return stripPrefix(unquote(rest.slice(second + 1)), "b/");
  }
  // Unquoted, and nearly always the same name twice: "a/x b/x". Splitting in the middle
  // stays right when the name itself contains " b/".
  const half = (rest.length - 1) / 2;
  if (Number.isInteger(half) && rest.slice(2, half) === rest.slice(half + 3)) return rest.slice(half + 3);
  const at = rest.lastIndexOf(" b/");
  return at >= 0 ? rest.slice(at + 3) : rest;
}

const stripPrefix = (path: string, prefix: string) => (path.startsWith(prefix) ? path.slice(prefix.length) : path);

const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };

/** Undoes git's C-style quoting of a path, octal UTF-8 bytes included. Unquoted paths come back as they are. */
export function unquote(path: string): string {
  if (!(path.length >= 2 && path.startsWith('"') && path.endsWith('"'))) return path;
  const bytes: number[] = [];
  const body = path.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c !== "\\") {
      bytes.push(...new TextEncoder().encode(c));
      continue;
    }
    const next = body[i + 1] ?? "";
    const octal = /^[0-7]{3}/.exec(body.slice(i + 1));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += 3;
    } else {
      bytes.push(ESCAPES[next] ?? next.charCodeAt(0));
      i += 1;
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** A removed line has no number in the new file, so the comment says which line it means. */
export function commentText(line: Pick<DiffLine, "kind" | "text">, body: string): string {
  if (line.kind !== "del") return body.trim();
  return `(On the removed line "${line.text.trim().slice(0, 120)}", numbered as in the old file.)\n${body.trim()}`;
}
