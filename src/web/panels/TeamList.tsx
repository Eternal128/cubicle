// Everyone on the team, with what they're doing in words. It replaces the
// colour legend that used to float over the office: each status colour sits
// next to its name ("Working", "Waiting for you"), so nobody has to learn a key.
// A row opens that person's drawer, like clicking them in the office.
import { checker, isChecker } from "../../shared/checkers.js";
import { SKILLS } from "../../shared/skills.js";
import type { Agent } from "../../shared/types.js";
import { STATUS_LABEL } from "../office/colors.js";

export function roleLabel(agent: Agent): string {
  if (agent.role === "lead") return "Lead";
  if (isChecker(agent.role)) return checker(agent.role).tag;
  return agent.skill ? SKILLS[agent.skill].title : "Builder";
}

/** What to say about someone: paused beats everything, then what they're doing, then their status. */
export function doing(agent: Agent): string {
  if (agent.paused) return "Paused";
  if ((agent.status === "working" || agent.status === "thinking") && agent.activity) return agent.activity;
  return STATUS_LABEL[agent.status];
}

export function TeamList({ agents, onSelect }: { agents: Agent[]; onSelect: (id: string) => void }) {
  return (
    <ul className="team-list" aria-label="The team">
      {agents.map((agent) => (
        <li key={agent.id}>
          <button className="team-row" onClick={() => onSelect(agent.id)} aria-label={`${agent.name}, ${roleLabel(agent)}: ${doing(agent)}`}>
            <span className={`status-dot s-${agent.paused ? "off" : agent.status}`} aria-hidden="true" />
            <span className="team-name">
              {agent.name} <span className="team-role">{roleLabel(agent)}</span>
            </span>
            <span className="team-doing">{doing(agent)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
