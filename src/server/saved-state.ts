// What .cubicle/state.json has to look like to be used. It can be cut short,
// edited by hand or written by any earlier Cubicle, so this asks only for what
// every version has saved and the code can't do without. Newer fields are
// checked when they're there, and ones it doesn't know are passed through.
import { z } from "zod";
import type { SavedState } from "./core/store.js";

const text = z.string();
const maybeText = z.string().nullish();

const agent = z.looseObject({
  id: text,
  // A number that got lost must not cost someone their whole board.
  costUsd: z.number().catch(0),
  turns: z.number().catch(0),
  sessionId: maybeText,
  sessionTaskId: maybeText,
  taskId: maybeText,
  branch: maybeText,
  paused: z.boolean().optional(),
  sessionCost: z.looseObject({ sessionId: text, usd: z.number() }).optional(),
  rateLimitedUntil: z.number().nullish(),
});

const task = z.looseObject({
  id: text,
  title: text,
  description: text,
  status: z.enum(["backlog", "spec_ready", "assigned", "in_progress", "checks", "review", "done"]),
  assigneeId: maybeText,
  branch: maybeText,
  prUrl: maybeText,
  note: maybeText,
  dependsOn: z.array(text).optional(),
  checks: z.array(z.looseObject({ gate: text, status: text })).optional(),
  pendingComments: z.array(z.looseObject({ path: text, line: z.number(), body: text })).optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const savedState = z.looseObject({
  agents: z.array(agent),
  tasks: z.array(task),
  messages: z.array(z.looseObject({ id: text, from: text, to: text, text, at: z.number() })),
  actionItems: z.array(z.looseObject({ id: text, agentId: text, question: text, answer: z.string().nullable(), at: z.number() })),
  log: z.array(z.looseObject({ id: text, agentId: text, kind: text, text, at: z.number() })),
  handedIssues: z.array(z.number()).optional(),
  mail: z
    .record(text, z.array(z.looseObject({ from: text, text, quiet: z.boolean().optional(), messageId: text.optional(), mode: z.enum(["ask", "build"]).optional() })))
    .optional(),
});

/** Reads saved state from the file's text. Throws a short reason if it can't be used. */
export function parseSavedState(json: string): Partial<SavedState> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("it isn't valid JSON");
  }
  const result = savedState.safeParse(raw);
  if (result.success) return result.data as unknown as Partial<SavedState>;
  const first = result.error.issues[0]!;
  throw new Error(`${first.path.join(".") || "the file"}: ${first.message}`);
}
