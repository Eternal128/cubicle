// Live team state: one EventSource, a snapshot on connect, then events.
// EventSource reconnects by itself; on reconnect the server sends a fresh
// snapshot, so the UI can't drift.
import { useEffect, useReducer, useState } from "react";
import type { ServerEvent, TeamState } from "../../shared/types.js";
import { HOSTED_DEMO } from "./client.js";
import { applyEvent } from "./reducer.js";

export type Connection = "connecting" | "live" | "offline";

export function useTeam(): { state: TeamState | null; connection: Connection } {
  const [state, dispatch] = useReducer(applyEvent, null);
  const [connection, setConnection] = useState<Connection>("connecting");

  useEffect(() => {
    if (HOSTED_DEMO) {
      // The hosted demo: subscribe to the in-browser team instead of a server.
      let unsubscribe: (() => void) | null = null;
      let cancelled = false;
      void import("../demo/engine.js")
        .then((engine) => {
          if (cancelled) return;
          unsubscribe = engine.subscribe(dispatch);
          setConnection("live");
        })
        .catch(() => setConnection("offline"));
      return () => {
        cancelled = true;
        unsubscribe?.();
      };
    }

    const source = new EventSource("/api/events");
    source.onopen = () => setConnection("live");
    source.onerror = () => setConnection(source.readyState === EventSource.CLOSED ? "offline" : "connecting");
    source.onmessage = (message: MessageEvent<string>) => {
      try {
        dispatch(JSON.parse(message.data) as ServerEvent);
      } catch {
        // Ignore a malformed frame; the next snapshot fixes everything.
      }
    };
    return () => source.close();
  }, []);

  return { state, connection };
}
