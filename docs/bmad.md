# BMad Method in this repository

[BMad Method](https://docs.bmad-method.org) (v7, skills-based) is installed for **Claude Code**: *Core Tools* + *BMad Method 7.2.1*. It is development tooling only — it ships no code into the apps or Docker images.

| Installed | Where |
|---|---|
| Skills (agents + workflows) | `.claude/skills/` |
| Version lock | `skills-lock.json` |
| Project conventions the agents follow | `CLAUDE.md` |

## First run
1. Open the project in Claude Code (or your skills-capable tool).
2. Say **`bmad setup`** — it creates `_bmad/` (project configuration) and asks a few questions.
3. Say **`bmad`** (or ask for help) to see what it can do for the size of change you have in mind: a quick fix, a feature, or a larger planning pass (brief → PRD → architecture → stories → implementation).

Commit `.claude/`, `skills-lock.json`, `_bmad/` and `_bmad-output/` (planning artefacts) so the team shares one setup.

## Maintenance
- Status: `npx bmad-method status` · Update: `npx bmad-method update`, then `bmad setup`
- Reinstall for another tool: `npx bmad-method install -m method -t <tool> -y` (e.g. `cursor`, `codex`)
- Prerequisites: Node 22+, Git, and [`uv`](https://docs.astral.sh/uv/) (used by BMad's setup scripts)

## How it fits the project's guardrails
`CLAUDE.md` tells BMad's agents the commands to run and the rules that must hold (route auth, additive migrations, audit events, no AI wording in product UI). CI is unchanged: changes under `.claude/` or `_bmad/` trigger no builds (see `tests/unit/affected.test.ts`).
