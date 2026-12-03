import { describe, expect, it } from "vitest";
import { checkEnvConflict, configFor, unmask } from "../../src/server/core/settings.js";
import { configSchema, SECRET_MASK, settingsBody } from "../../src/shared/schemas.js";
import { maskedUnderNewName, removedEnvNames } from "../../src/web/panels/SettingsModal.js";

const saved = () => configSchema.parse({ env: { A_KEY: "real-a", B_KEY: "real-b" } });
const base = { team: [{ name: "Ada", skill: "frontend" }], turnBudgetUsd: 1, agentBudgetUsd: 5, workerAllowedTools: [] };

describe("the settings body for env and clearEnv", () => {
  it("leaves env undefined when it is not sent, so 'not sent' differs from 'sent empty'", () => {
    expect(settingsBody.parse(base).env).toBeUndefined();
    expect(settingsBody.parse({ ...base, env: {} }).env).toEqual({});
  });

  it("accepts clearEnv as a list of names and leaves it undefined otherwise", () => {
    expect(settingsBody.parse(base).clearEnv).toBeUndefined();
    expect(settingsBody.parse({ ...base, clearEnv: ["A_KEY"] }).clearEnv).toEqual(["A_KEY"]);
  });

  it("refuses a clearEnv that is not a list of strings", () => {
    expect(settingsBody.safeParse({ ...base, clearEnv: "A_KEY" }).success).toBe(false);
    expect(settingsBody.safeParse({ ...base, clearEnv: [1] }).success).toBe(false);
  });
});

describe("merging env on save", () => {
  const body = (extra: object) => settingsBody.parse({ ...base, ...extra });

  it("works from a body parsed by the schema, with env absent", () => {
    expect(configFor(body({}), saved()).env).toEqual({ A_KEY: "real-a", B_KEY: "real-b" });
  });

  it("works from a parsed body with a masked entry, a new one, and a clear together", () => {
    const next = configFor(body({ env: { A_KEY: SECRET_MASK, C_KEY: "c" }, clearEnv: ["B_KEY"] }), saved());
    expect(next.env).toEqual({ A_KEY: "real-a", C_KEY: "c" });
  });

  it("accepts a masked value and a clear for the same name, and clears it", () => {
    const next = configFor(body({ env: { A_KEY: SECRET_MASK }, clearEnv: ["A_KEY"] }), saved());
    expect(next.env).toEqual({ B_KEY: "real-b" });
  });

  it("does not let the same save twice change the result", () => {
    const once = configFor(body({ env: { A_KEY: "x" }, clearEnv: ["B_KEY"] }), saved());
    const twice = configFor(body({ env: { A_KEY: "x" }, clearEnv: ["B_KEY"] }), once);
    expect(twice.env).toEqual(once.env);
  });

  it("clears every variable when every name is listed", () => {
    expect(configFor(body({ clearEnv: ["A_KEY", "B_KEY"] }), saved()).env).toEqual({});
  });

  it("starts from nothing saved: masked entries are dropped, real ones are stored", () => {
    const empty = configSchema.parse({});
    expect(configFor(body({ env: { X: SECRET_MASK, Y: "y" } }), empty).env).toEqual({ Y: "y" });
  });

  it("never stores the mask value anywhere in the saved env", () => {
    const next = configFor(body({ env: { A_KEY: SECRET_MASK, GHOST: SECRET_MASK } }), saved());
    expect(Object.values(next.env)).not.toContain(SECRET_MASK);
  });

  it("does not carry clearEnv into the saved config", () => {
    const next = configFor(body({ clearEnv: ["A_KEY"] }), saved());
    expect(next).not.toHaveProperty("clearEnv");
    expect(JSON.stringify(next)).not.toContain("clearEnv");
  });

  it("does not modify the saved config it was given", () => {
    const before = saved();
    configFor(body({ env: { A_KEY: "x" }, clearEnv: ["B_KEY"] }), before);
    expect(before.env).toEqual({ A_KEY: "real-a", B_KEY: "real-b" });
  });

  it("refuses a name that has a real value and is cleared, even when the value is empty", () => {
    expect(() => configFor(body({ env: { A_KEY: "" }, clearEnv: ["A_KEY"] }), saved())).toThrow(/A_KEY/);
  });

  it("names the clashing variable, not another cleared one, and leaks no value", () => {
    const attempt = () => configFor(body({ env: { B_KEY: "hunter2" }, clearEnv: ["A_KEY", "B_KEY"] }), saved());
    expect(attempt).toThrow(/B_KEY/);
    expect(attempt).not.toThrow(/hunter2|real-a|real-b/);
  });

  it("refuses the clash through unmask as well", () => {
    const parsed = settingsBody.parse({ ...base, env: { A_KEY: "n" }, clearEnv: ["A_KEY"] });
    expect(() => unmask(parsed as never, saved())).toThrow(/A_KEY/);
  });

  it("leaves MCP server env and headers behaving as before (out of scope)", () => {
    const prev = configSchema.parse({ mcpServers: { db: { command: "x", args: [], env: { PW: "real" } } } });
    const next = configFor(body({ mcpServers: { db: { command: "x", args: [], env: { PW: SECRET_MASK } } } }), prev);
    expect(next.mcpServers.db).toMatchObject({ env: { PW: "real" } });
    const dropped = configFor(body({ mcpServers: { db: { command: "x", args: [], env: {} } } }), prev);
    expect(dropped.mcpServers.db).toMatchObject({ env: {} });
  });
});

describe("which names the window asks to clear", () => {
  it("is empty when nothing was removed", () => {
    expect(removedEnvNames({ A: SECRET_MASK }, { A: SECRET_MASK })).toEqual([]);
  });

  it("is empty when nothing was loaded", () => {
    expect(removedEnvNames({}, {})).toEqual([]);
    expect(removedEnvNames(undefined, undefined)).toEqual([]);
  });

  it("does not list a variable that was edited to an empty value", () => {
    expect(removedEnvNames({ A: SECRET_MASK }, { A: "" })).toEqual([]);
  });

  it("lists a renamed variable's old name and not its new one", () => {
    expect(removedEnvNames({ OLD: SECRET_MASK }, { NEW: "v" })).toEqual(["OLD"]);
  });

  it("lists every loaded name when the box is emptied", () => {
    expect(removedEnvNames({ A: SECRET_MASK, B: SECRET_MASK }, undefined)).toEqual(["A", "B"]);
  });
});

describe("a variable named like something every object has", () => {
  it("is cleared when the window loaded it and its line is gone", () => {
    expect(removedEnvNames({ constructor: SECRET_MASK, toString: SECRET_MASK }, {})).toEqual(["constructor", "toString"]);
  });

  it("can be cleared without being taken for a name that's also given a value", () => {
    expect(() => checkEnvConflict({ env: {}, clearEnv: ["constructor"] })).not.toThrow();
    expect(() => checkEnvConflict({ env: { constructor: "x" }, clearEnv: ["constructor"] })).toThrow(/constructor/);
  });
});

describe("a masked value under a new name", () => {
  it("is refused with a sentence naming the new name: the saved value stays with the old one", () => {
    expect(maskedUnderNewName({ API_KEY: SECRET_MASK }, { API_TOKEN: SECRET_MASK })).toBe(
      "Type a value for API_TOKEN: renaming a variable doesn't carry its saved value.",
    );
    expect(maskedUnderNewName({}, { constructor: SECRET_MASK })).toMatch(/^Type a value for constructor/);
  });

  it("is fine under its own name, and a typed value is fine under any name", () => {
    expect(maskedUnderNewName({ API_KEY: SECRET_MASK }, { API_KEY: SECRET_MASK, NEW: "v" })).toBeNull();
    expect(maskedUnderNewName(undefined, { NEW: "v" })).toBeNull();
    expect(maskedUnderNewName(undefined, undefined)).toBeNull();
  });
});
