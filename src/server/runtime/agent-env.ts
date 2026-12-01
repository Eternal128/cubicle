// The environment an agent's Claude Code process starts with. Agents read
// untrusted text (issues, web pages, dependencies' code), so they don't get
// your shell's secrets by default: tokens, keys and passwords, and URLs with a
// password in them, are held back. Claude Code's own variables (CLAUDE_*,
// ANTHROPIC_*) are kept, as is anything you name in "passEnv" or set in Settings → Environment.

/** Names that look like a secret: a TOKEN, KEY, SECRET, PASSWORD… part. */
const SECRET_NAME = /(^|_)(TOKEN|TOKENS|SECRET|SECRETS|PASSWORD|PASSWD|PASS|PWD|KEY|KEYS|APIKEY|PRIVATE|CREDENTIAL|CREDENTIALS|AUTH|COOKIE|DSN|SIGNATURE)(_|$)/i;
/** A value like postgres://user:password@host. */
const URL_WITH_PASSWORD = /[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i;

/** Claude Code's own settings and sign-in: the process we start is Claude Code, so it keeps them. */
const FOR_CLAUDE_CODE = /^(CLAUDE|ANTHROPIC)_/;
const BEDROCK = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_BEARER_TOKEN_BEDROCK"];
/** Look secret by name, but are paths or sockets that tools need. */
const NOT_SECRETS = ["PWD", "OLDPWD", "SSH_AUTH_SOCK", "GPG_AGENT_INFO", "GOOGLE_APPLICATION_CREDENTIALS", "XAUTHORITY"];

export function looksSecret(name: string, value: string): boolean {
  if (NOT_SECRETS.includes(name)) return false;
  return SECRET_NAME.test(name) || URL_WITH_PASSWORD.test(value);
}

/**
 * Your shell's environment minus what looks secret. `passEnv` names
 * variables to keep anyway. Returns the environment and the names held back.
 */
export function agentEnv(shell: Record<string, string | undefined>, passEnv: readonly string[] = []): { env: Record<string, string>; withheld: string[] } {
  const keep = new Set([...passEnv, ...(shell.CLAUDE_CODE_USE_BEDROCK ? BEDROCK : [])]);
  const env: Record<string, string> = {};
  const withheld: string[] = [];
  for (const [name, value] of Object.entries(shell)) {
    if (value === undefined) continue;
    if (keep.has(name) || FOR_CLAUDE_CODE.test(name) || !looksSecret(name, value)) env[name] = value;
    else withheld.push(name);
  }
  return { env, withheld: withheld.sort() };
}
