// The side panel: everything about the team that isn't the office itself.
// Questions and plans waiting on you sit on top whenever there are any, so
// they're never behind a tab; below them, tabs for the chat, the task board,
// the activity feed and the team. The office keeps the rest of the screen,
// with nothing floating over it but the caption line.
import { type KeyboardEvent, type RefObject, Suspense } from "react";
import type { TeamState } from "../../shared/types.js";
import { openQuestions } from "../data/reducer.js";
import { ChatPanel } from "../panels/ChatPanel.js";
import { ActionItems, ActivityFeed, PanelSkeleton, TaskBoard, TeamList } from "../panels/lazy.js";
import { Icon } from "./Icon.js";

export type RailTab = "chat" | "board" | "activity" | "team";
export const RAIL_TABS: RailTab[] = ["chat", "board", "activity", "team"];

const TITLES: Record<RailTab, string> = { chat: "Chat", board: "Board", activity: "Activity", team: "Team" };
const KEYS: Record<RailTab, string> = { chat: "c", board: "b", activity: "a", team: "" };

export function Rail({
  state,
  tab,
  onTab,
  onHide,
  unread,
  chatInput,
  onSelectAgent,
  onWhyMerge,
  readOnly = false,
}: {
  state: TeamState;
  tab: RailTab;
  onTab: (tab: RailTab) => void;
  onHide: () => void;
  unread: number;
  chatInput: RefObject<HTMLTextAreaElement | null>;
  onSelectAgent: (id: string) => void;
  onWhyMerge: (taskId: string) => void;
  /** Replay: the team as it was. Nothing here may act on the live team, so questions and the composer are left out. */
  readOnly?: boolean;
}) {
  const questions = readOnly ? [] : openQuestions(state);
  const counts: Partial<Record<RailTab, number>> = { board: state.tasks.length, chat: unread };

  // Arrow keys move between tabs, as screen-reader users expect of a tab list.
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = RAIL_TABS[(RAIL_TABS.indexOf(tab) + step + RAIL_TABS.length) % RAIL_TABS.length]!;
    onTab(next);
    document.getElementById(`rail-tab-${next}`)?.focus();
  };

  return (
    <aside className="rail" aria-label="Side panel">
      {questions.length > 0 && (
        <div className="rail-needs">
          <Suspense fallback={<PanelSkeleton rows={3} />}>
            <ActionItems items={questions} agents={state.agents} tasks={state.tasks} />
          </Suspense>
        </div>
      )}
      <div className="rail-head">
        <div className="rail-tabs" role="tablist" aria-label="Side panel">
          {RAIL_TABS.map((t) => (
            <button
              key={t}
              id={`rail-tab-${t}`}
              role="tab"
              className="rail-tab"
              aria-selected={tab === t}
              aria-controls="rail-pane"
              tabIndex={tab === t ? 0 : -1}
              title={KEYS[t] ? `${TITLES[t]} (${KEYS[t]})` : TITLES[t]}
              onClick={() => onTab(t)}
              onKeyDown={onTabKey}
            >
              {TITLES[t]}
              {(counts[t] ?? 0) > 0 && <span className={`count${t === "chat" ? " count-new" : ""}`}>{counts[t]}</span>}
            </button>
          ))}
        </div>
        <button className="icon-btn rail-hide" onClick={onHide} aria-label="Hide the side panel (c)" title="Hide the side panel (c)">
          <Icon name="sidebar" />
        </button>
      </div>
      <div className="rail-pane" id="rail-pane" role="tabpanel" aria-labelledby={`rail-tab-${tab}`}>
        {tab === "chat" && <ChatPanel state={state} inputRef={chatInput} readOnly={readOnly} />}
        {tab === "board" && (
          <Suspense fallback={<PanelSkeleton rows={5} />}>
            <TaskBoard
              tasks={state.tasks}
              agents={state.agents}
              onSelectAgent={onSelectAgent}
              onWhyMerge={onWhyMerge}
              readOnly={readOnly}
            />
          </Suspense>
        )}
        {tab === "activity" && (
          <Suspense fallback={<PanelSkeleton rows={6} />}>
            <ActivityFeed state={state} />
          </Suspense>
        )}
        {tab === "team" && (
          <Suspense fallback={<PanelSkeleton rows={4} />}>
            <TeamList agents={state.agents} onSelect={onSelectAgent} />
          </Suspense>
        )}
      </div>
    </aside>
  );
}
