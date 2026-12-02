// The setup checklist the demo shows: what `cubicle doctor` would say on a
// machine that's ready. (The real checklist comes from doctor.ts.)
import type { SetupCheck } from "../../shared/types.js";

export const DEMO_CHECKS: SetupCheck[] = [
  { name: "Node.js", ok: true, detail: "v24 (demo)", required: true },
  { name: "Git", ok: true, detail: "git version 2.47 (demo)", required: true },
  { name: "Repository", ok: true, detail: "acme-store (demo)", required: true },
  { name: "Claude Code", ok: true, detail: "not needed in the demo: the team is scripted", required: true },
  { name: "Sandbox", ok: true, detail: "on: commands write only in each agent's folder and reach only allowed websites", required: true },
  { name: "GitHub CLI", ok: true, detail: "not needed in the demo: PRs are pretend", required: false },
];
