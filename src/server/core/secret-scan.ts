// Finds credentials a branch adds, before Cubicle pushes it. Reads a patch
// (every commit on the branch, so a key added and then deleted still counts:
// it would still be pushed in the history). Only high-confidence formats, so a
// refusal is almost always right; values that say they're fake are skipped.
// Never returns the secret itself, only what kind it is and where.

export interface SecretFinding {
  kind: string;
  file: string;
  /** The line in the new file, when the patch says. */
  line: number | null;
}

const PATTERNS: [kind: string, pattern: RegExp][] = [
  ["a private key", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/],
  ["an AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ["an Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["an OpenAI API key", /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/],
  ["a Stripe live key", /\b[rs]k_live_[A-Za-z0-9]{16,}\b/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
];

/** Documentation and test values announce themselves; real keys don't. */
const PLACEHOLDER = /example|dummy|fake|sample|placeholder|redacted|x{6,}|0{8,}/i;

/**
 * Reads a patch one line at a time, so a long history never has to fit in
 * memory. Counts each hunk's lines: an added line that starts with "++ " looks
 * like a file header, and would hide what's on it.
 */
export class PatchScan {
  readonly found: SecretFinding[] = [];
  private file = "";
  private line: number | null = null;
  private oldLeft = 0;
  private newLeft = 0;

  read(text: string): void {
    if (text.startsWith("diff --")) this.oldLeft = this.newLeft = 0; // the next file: no line in a hunk starts like this
    const inHunk = this.oldLeft > 0 || this.newLeft > 0;
    if (!inHunk) {
      if (text.startsWith("+++ ")) {
        this.file = text.slice(4).replace(/^b\//, "").replace(/\t$/, ""); // git ends a name that has spaces with a tab
        this.line = null;
        return;
      }
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
      if (hunk) {
        this.oldLeft = Number(hunk[1] ?? 1);
        this.line = Number(hunk[2]);
        this.newLeft = Number(hunk[3] ?? 1);
        return;
      }
    }
    if (text.startsWith("+")) {
      this.check(text);
      if (this.line !== null) this.line++;
      this.newLeft--;
    } else if (text.startsWith("-")) {
      this.oldLeft--;
    } else if (!text.startsWith("\\")) {
      if (this.line !== null) this.line++; // a context line
      this.oldLeft--;
      this.newLeft--;
    }
  }

  private check(text: string): void {
    const { file, line } = this;
    for (const [kind, pattern] of PATTERNS) {
      const match = pattern.exec(text);
      if (match && !PLACEHOLDER.test(match[0]) && !PLACEHOLDER.test(text)) {
        if (!this.found.some((f) => f.kind === kind && f.file === file && f.line === line)) this.found.push({ kind, file, line });
        break;
      }
    }
  }
}

export function findSecrets(patch: string): SecretFinding[] {
  const scan = new PatchScan();
  for (const line of patch.split("\n")) scan.read(line);
  return scan.found;
}

/** The refusal an agent gets: what and where, and how to fix it, never the value. */
export function secretsNotice(found: SecretFinding[]): string {
  const where = found
    .slice(0, 5)
    .map((f) => `${f.kind} in ${f.file || "a file"}${f.line ? ` line ${f.line}` : ""}`)
    .join("; ");
  const more = found.length > 5 ? ` (and ${found.length - 5} more)` : "";
  return (
    `This branch adds what looks like a secret: ${where}${more}. Cubicle won't push it, because it would stay in the history even if you delete it later. ` +
    "Read the value from an environment variable instead, then take it out of every commit on the branch (git reset --soft to the base branch and commit again), and open the pull request again. " +
    'If it\'s a made-up value for a test, put "example" or "fake" in it.'
  );
}
