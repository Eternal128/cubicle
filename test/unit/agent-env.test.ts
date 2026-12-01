import { describe, expect, it } from "vitest";
import { agentEnv, looksSecret } from "../../src/server/runtime/agent-env.js";

const shell = {
  PATH: "/usr/bin",
  HOME: "/Users/me",
  PWD: "/Users/me/shop",
  LANG: "en_CA.UTF-8",
  SSH_AUTH_SOCK: "/tmp/ssh.sock",
  NODE_ENV: "test",
  ANTHROPIC_API_KEY: "sk-ant-x",
  CLAUDE_CODE_OAUTH_TOKEN: "oauth-x",
  CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH: "1",
  GH_TOKEN: "ghp_x",
  GITHUB_TOKEN: "ghp_y",
  OPENAI_API_KEY: "sk-x",
  STRIPE_SECRET_KEY: "sk_live_x",
  DB_PASSWORD: "hunter2",
  AWS_SECRET_ACCESS_KEY: "aws-x",
  DATABASE_URL: "postgres://app:hunter2@db.internal:5432/shop",
  REDIS_URL: "redis://localhost:6379",
  UNSET: undefined,
};

describe("what agents get from your shell", () => {
  it("keeps ordinary variables and Claude Code's own, and holds back secrets", () => {
    const { env, withheld } = agentEnv(shell);
    expect(Object.keys(env).sort()).toEqual(["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH", "HOME", "LANG", "NODE_ENV", "PATH", "PWD", "REDIS_URL", "SSH_AUTH_SOCK"]);
    expect(withheld).toEqual(["AWS_SECRET_ACCESS_KEY", "DATABASE_URL", "DB_PASSWORD", "GH_TOKEN", "GITHUB_TOKEN", "OPENAI_API_KEY", "STRIPE_SECRET_KEY"]);
  });

  it("passes through what you name in passEnv", () => {
    const { env, withheld } = agentEnv(shell, ["OPENAI_API_KEY", "DATABASE_URL"]);
    expect(env.OPENAI_API_KEY).toBe("sk-x");
    expect(env.DATABASE_URL).toContain("hunter2");
    expect(withheld).not.toContain("OPENAI_API_KEY");
  });

  it("keeps AWS keys when Claude Code signs in through Bedrock", () => {
    const { env } = agentEnv({ ...shell, CLAUDE_CODE_USE_BEDROCK: "1" });
    expect(env.AWS_SECRET_ACCESS_KEY).toBe("aws-x");
    expect(env.GH_TOKEN).toBeUndefined();
  });

  it("judges by each part of the name, not by letters inside a word", () => {
    expect(looksSecret("MONKEY_COUNT", "3")).toBe(false);
    expect(looksSecret("KEYBOARD", "us")).toBe(false);
    expect(looksSecret("BYPASS_CACHE", "1")).toBe(false);
    expect(looksSecret("NPM_TOKEN", "x")).toBe(true);
    expect(looksSecret("SENTRY_DSN", "https://key@sentry.io/1")).toBe(true);
    expect(looksSecret("API_KEY", "x")).toBe(true);
    expect(looksSecret("WEBHOOK_URL", "https://user:pw@hooks.example.com")).toBe(true);
  });

  it("catches the secrets a first version missed", () => {
    for (const [name, value] of [
      ["PGPASSWORD", "x"],
      ["GITHUB_PAT", "x"],
      ["GH_TOKEN2", "x"],
      ["GPG_PASSPHRASE", "x"],
      ["AZURE_STORAGE_CONNECTION_STRING", "DefaultEndpointsProtocol=https;AccountKey=x"],
      ["SLACK_WEBHOOK_URL", "https://hooks.slack.com/services/T0/B0/XYZ"],
      ["CACHE_URL", "redis://:hunter2@cache:6379"],
      ["DB", "postgres://db.internal/shop?password=hunter2"],
    ] as const) {
      expect(looksSecret(name, value), name).toBe(true);
    }
  });

  it("keeps proxies and paths that only look secret, so Claude Code can still reach the API", () => {
    expect(looksSecret("HTTPS_PROXY", "http://me:pw@proxy:8080")).toBe(false);
    expect(looksSecret("https_proxy", "http://me:pw@proxy:8080")).toBe(false);
    expect(looksSecret("SSH_KEY_PATH", "/Users/me/.ssh/id")).toBe(false);
    expect(looksSecret("AWS_SHARED_CREDENTIALS_FILE", "/Users/me/.aws/credentials")).toBe(false);
  });

  it("keeps AWS keys when Bedrock is turned on in Settings, not just in the shell", () => {
    const { env } = agentEnv({ AWS_ACCESS_KEY_ID: "a", AWS_SECRET_ACCESS_KEY: "s" }, [], { CLAUDE_CODE_USE_BEDROCK: "1" });
    expect(env.AWS_SECRET_ACCESS_KEY).toBe("s");
  });

  it("ignores case in names, as Windows does", () => {
    const { env } = agentEnv({ anthropic_api_key: "sk", NPM_TOKEN: "n", gh_token: "g" }, ["npm_token"]);
    expect(env).toEqual({ anthropic_api_key: "sk", NPM_TOKEN: "n" });
  });
});

