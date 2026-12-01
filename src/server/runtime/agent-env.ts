// The environment an agent's Claude Code process starts with. Agents read
// untrusted text (issues, web pages, dependencies' code), so they don't get
// your shell's secrets by default: tokens, keys and passwords, and URLs with a
// password in them, are held back. Claude Code's own variables (CLAUDE_*,
// ANTHROPIC_*) are kept, as is anything you name in "passEnv" or set in Settings → Environment.

/** Names with a secret-looking part (digits after it count: GH_TOKEN2). */
const SECRET_PART = /(^|_)(TOKEN|TOKENS|SECRET|SECRETS|PASSWORD|PASSWD|PASS|PWD|KEY|KEYS|APIKEY|PRIVATE|CREDENTIAL|CREDENTIALS|AUTH|COOKIE|DSN|SIGNATURE|PAT|PASSPHRASE|WEBHOOK)\d*(_|$)/i;
/** …or a secret word anywhere in the name (PGPASSWORD, AZURE_STORAGE_CONNECTION_STRING). */
const SECRET_ANYWHERE = /PASSWORD|PASSPHRASE|CONNECTION_?STRING/i;
/** A value like postgres://user:password@host or redis://:password@host. */
const URL_WITH_PASSWORD = /[a-z][a-z0-9+.-]*:\/\/[^/\s:@]*:[^/\s@]+@/i;
/** A value with a secret in its query: ?password=…, &token=…, &key=…. */
const URL_WITH_SECRET_PARAM = /[?&](password|passwd|pwd|token|access_token|api_?key|key|secret|sig|signature)=[^&\s]+/i;

/** Claude Code's own settings and sign-in: the process we start is Claude Code, so it keeps them. */
const FOR_CLAUDE_CODE = /^(CLAUDE|ANTHROPIC)_/i;
const BEDROCK = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_BEARER_TOKEN_BEDROCK"];
/** Look secret by name, but are paths or sockets that tools need. */
const NOT_SECRETS = new Set(["PWD", "OLDPWD", "SSH_AUTH_SOCK", "GPG_AGENT_INFO", "GPG_TTY", "GOOGLE_APPLICATION_CREDENTIALS", "XAUTHORITY"]);
/** Where a file or folder is, not what's in it: SSH_KEY_PATH, AWS_SHARED_CREDENTIALS_FILE. */
const A_PATH = /_(PATH|FILE|DIR|HOME|SOCK)$/i;
/** Proxies: Claude Code needs them to reach the API, even with a password in them. */
const PROXY = /^(HTTPS?|ALL|NO|FTP)_PROXY$/i;

export function looksSecret(name: string, value: string): boolean {
  const upper = name.toUpperCase(); // Windows names ignore case
  if (NOT_SECRETS.has(upper) || A_PATH.test(upper) || PROXY.test(upper)) return false;
  return SECRET_PART.test(upper) || SECRET_ANYWHERE.test(upper) || URL_WITH_PASSWORD.test(value) || URL_WITH_SECRET_PARAM.test(value);
}

/**
 * Your shell's environment minus what looks secret. `passEnv` names
 * variables to keep anyway. Returns the environment and the names held back.
 */
export function agentEnv(
  shell: Record<string, string | undefined>,
  passEnv: readonly string[] = [],
  /** Variables set in Settings → Environment: they can turn on Bedrock too. */
  configured: Record<string, string> = {},
): { env: Record<string, string>; withheld: string[] } {
  const bedrock = [shell, configured].some((vars) => Object.entries(vars).some(([k, v]) => k.toUpperCase() === "CLAUDE_CODE_USE_BEDROCK" && v));
  const keep = new Set([...passEnv, ...(bedrock ? BEDROCK : [])].map((n) => n.toUpperCase()));
  const env: Record<string, string> = {};
  const withheld: string[] = [];
  for (const [name, value] of Object.entries(shell)) {
    if (value === undefined) continue;
    if (keep.has(name.toUpperCase()) || FOR_CLAUDE_CODE.test(name) || !looksSecret(name, value)) env[name] = value;
    else withheld.push(name);
  }
  return { env, withheld: withheld.sort() };
}
