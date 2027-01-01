// The scan Cubicle runs before it pushes a branch. Test values are built at
// runtime so this file never holds a whole key (and GitHub's own push
// protection doesn't trip on it).
import { describe, expect, it } from "vitest";
import { findSecrets, secretsNotice } from "../../src/server/core/secret-scan.js";

const k = (...parts: string[]) => parts.join("");
const AWS = k("AKIA", "Q7ZR".repeat(4));
const GITHUB = k("ghp", "_", "a1B2c3D4e5".repeat(4));
const ANTHROPIC = k("sk-ant-", "api03-", "Zq9".repeat(10));
const STRIPE = k("sk", "_live_", "51Hq".repeat(6));
const PEM = k("-----BEGIN ", "RSA PRIVATE", " KEY-----");

const patch = (file: string, start: number, lines: string[]) => [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, `@@ -0,0 +${start},${lines.length} @@`, ...lines].join("\n");

describe("findSecrets", () => {
  it("finds each kind of key a branch adds, with the file and line", () => {
    const found = findSecrets(
      [
        patch("src/config.ts", 10, [" const region = 'eu';", `+const key = "${AWS}";`, `+const gh = "${GITHUB}";`]),
        patch("deploy/id_rsa", 1, [`+${PEM}`]),
        patch(".env.production", 3, [`+ANTHROPIC_API_KEY=${ANTHROPIC}`, `+STRIPE=${STRIPE}`]),
      ].join("\n"),
    );
    expect(found).toEqual([
      { kind: "an AWS access key", file: "src/config.ts", line: 11 },
      { kind: "a GitHub token", file: "src/config.ts", line: 12 },
      { kind: "a private key", file: "deploy/id_rsa", line: 1 },
      { kind: "an Anthropic API key", file: ".env.production", line: 3 },
      { kind: "a Stripe live key", file: ".env.production", line: 4 },
    ]);
  });

  it("ignores removed lines, made-up values and look-alikes", () => {
    expect(
      findSecrets(
        patch("README.md", 1, [
          `-const old = "${AWS}";`, // removing a key is good
          `+const docs = "${k("AKIA", "IOSFODNN7", "EXAMPLE")}";`, // AWS's own documentation value
          `+const fake = "${k("ghp", "_", "fake", "x".repeat(36))}";`,
          "+const id = 'AKIA-not-a-key';",
          "+sk_test_123 is a Stripe test key, not a live one",
        ]),
      ),
    ).toEqual([]);
  });

  it("counts a key added and then deleted, because it's still in the history", () => {
    const history = [patch("src/a.ts", 1, [`+export const KEY = "${AWS}";`]), patch("src/a.ts", 1, [`-export const KEY = "${AWS}";`, "+export const KEY = process.env.KEY;"])].join("\n");
    expect(findSecrets(history)).toEqual([{ kind: "an AWS access key", file: "src/a.ts", line: 1 }]);
  });

  it("reads an added line that looks like a file header", () => {
    expect(findSecrets(patch("notes.diff", 1, [`+++ ${AWS}`]))).toEqual([{ kind: "an AWS access key", file: "notes.diff", line: 1 }]);
  });

  it("says what and where, never the value", () => {
    const notice = secretsNotice([{ kind: "an AWS access key", file: "src/config.ts", line: 11 }]);
    expect(notice).toMatch(/^This branch adds what looks like a secret: an AWS access key in src\/config\.ts line 11\. Cubicle won't push it/);
    expect(notice).toMatch(/git reset --soft/);
    expect(notice).not.toContain(AWS);
  });
});
