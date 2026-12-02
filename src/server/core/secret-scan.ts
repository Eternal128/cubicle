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

export function findSecrets(patch: string): SecretFinding[] {
  const found: SecretFinding[] = [];
  let file = "";
  let line: number | null = null;
  for (const text of patch.split("\n")) {
    if (text.startsWith("+++ ")) {
      file = text.slice(4).replace(/^b\//, "");
      line = null;
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (text.startsWith("+")) {
      for (const [kind, pattern] of PATTERNS) {
        const match = pattern.exec(text);
        if (match && !PLACEHOLDER.test(match[0]) && !PLACEHOLDER.test(text)) {
          if (!found.some((f) => f.kind === kind && f.file === file && f.line === line)) found.push({ kind, file, line });
          break;
        }
      }
      if (line !== null) line++;
    } else if (!text.startsWith("-") && line !== null) {
      line++; // a context line
    }
  }
  return found;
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
