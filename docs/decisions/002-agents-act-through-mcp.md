# 002: Agents act through MCP tools, not by parsing their text

**Status:** Accepted

## Context
The lead must create and assign tasks, and workers must report progress and open pull requests. We could ask the model to write a special format and parse it, or give it tools.

## Decision
Cubicle runs an MCP server with one endpoint per agent (`/mcp/<agentId>`). Each role sees only its own tools. Every input is validated with zod, and every refusal is a sentence the model can act on ("Ada is busy with task_3").

## Why
Tool calls are typed and validated. The model gets precise errors back and corrects itself. Regexes over free text break the moment the model phrases something differently.

## Consequences
All rules (state machine, branch names, attribution checks) live in one place, `core/tool-host.ts`. The scripted demo calls the same class, so the demo exercises the real checks.
