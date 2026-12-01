# 006: Server-Sent Events for live updates

**Status:** Accepted

## Context
The UI must show desk status, the board, chat and costs as they change.

## Decision
The browser gets a full snapshot on connect, then one typed `ServerEvent` per change over SSE. User actions go over plain REST.

## Why not WebSockets
The UI only needs server → browser streaming. SSE is plain HTTP, reconnects on its own and needs no extra library.
