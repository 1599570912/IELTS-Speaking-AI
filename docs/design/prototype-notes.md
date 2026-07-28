# Prototype Notes

## 1. Entry Point

The first static prototype lives at:

```text
language-learning-prototype.html
```

It reads seed content from:

```text
data/language-learning/seed-content-v1.json
```

When served through the local Node API, it can also read content and state from:

```text
/api/content
/api/state
```

## 2. Current Capabilities

The prototype can:

- switch between English and Japanese
- generate a small daily pack from seed tasks
- show a learner-facing daily session path for review, gist comprehension, active substitution, and multi-turn practice
- filter the task view by recommended/all/unfinished/completed/re-encounter-linked tasks
- show compact daily pack insight cards for task coverage, recommendation size, and review signals
- show compact progress insights for next action, recent activity trend, and error/ability signal from `/api/progress`, with local fallback when the API is unavailable
- open a full progress dashboard inside the prototype workspace, showing learning overview, recent trend, ability evidence, error themes, next action, and memory pressure
- use a small standalone learning engine module
- display scenario context
- gate dialogue lines until the learner passes gist comprehension, then reveal them with Chinese translations
- show reusable expressions for the selected task
- derive a four-step practice plan for every task: gist, substitution, shadowing, and roleplay
- unlock each step from demonstrated success and persist the practice session in `localStorage`
- derive per-task mastery, trend, independent success, and recommended support from persisted practice events
- adapt initial hints from historical evidence and automatically raise support by one level after failed substitution or roleplay turns
- show practice mastery in the focused rail and aggregate it by task in the full progress dashboard
- run a 3–5 turn roleplay with progressive hints, correction retry, automatic task completion, and offline fallback
- run a cross-scenario transfer challenge from the completion summary
- support an optional external HTTP roleplay provider through server-side environment variables
- include an optional OpenAI Responses API roleplay provider endpoint that requires server-side key and explicit model configuration
- show roleplay provider, fallback source, counterpart message, hint, task progress, and contract version in feedback
- use browser speech recognition for shadowing and roleplay, with text checking when recognition is unavailable
- complete a task automatically after successful multi-turn roleplay through the local API, with `localStorage` fallback
- show a session summary after successful roleplay
- show activated expressions, memory status, and re-encounter hints in the session summary
- keep a small local session history list for reopening recent summaries
- log attempts, hints, roleplay turns, retries, and transfer results in the local API state file, with `localStorage` fallback
- serialize file-backed state mutations and atomically replace snapshots so concurrent roleplay/state requests remain readable
- track expression memory state in the local API state file, with `localStorage` fallback
- show due expressions in a re-encounter queue
- open a focused review session from a due expression
- update a single expression with "remembered" or "needs support"
- show a compact expression memory overview with status and next due date
- filter expression memory by due/status
- open per-expression memory detail with examples, status, and recent history
- show recent local learning events for debugging the loop
- show the daily pack recommendation reason
- reset local progress
- generate deterministic SQL seed inserts and a static API table mock
- expose a local Node API for content, state, progress summaries with timeline/error themes, daily packs, roleplay, expression review, and speech text feedback

It does not yet include:

- production database persistence
- configured paid/provider-backed AI roleplay with a real key/model
- raw audio upload or deep pronunciation scoring
- real recommendation scoring
- user accounts

## 3. Local Preview

Because the prototype uses `fetch()` to load JSON, it should be served through a local static server rather than opened directly as a file.

Recommended command from the project root:

```bash
npm run start:language-api
```

Then open:

```text
http://127.0.0.1:8022/language-learning-prototype.html
```

Static-only fallback:

```bash
/usr/bin/python3 -m http.server 8020 --bind 127.0.0.1
```

Then open:

```text
http://127.0.0.1:8020/language-learning-prototype.html
```

## 4. Verification

Run the full prototype validation suite with Node:

```bash
node scripts/validate-language-prototype.mjs
```

If using the bundled Codex runtime in this workspace:

```bash
/Users/pengxiaochuan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/validate-language-prototype.mjs
```

There is also an npm script:

```bash
npm run validate:language-prototype
```

The first backend schema draft can be checked with:

```bash
npm run validate:language-schema
```

The seed-to-schema mapping can be checked with:

```bash
npm run validate:language-seed-map
```

The generated schema and seed SQL can be loaded into a temporary SQLite database with:

```bash
npm run validate:language-sqlite
```

This checks real SQLite table creation, seed row counts, foreign keys, JSON columns, indexes, and learning-state writes.

The local API can also be smoke-tested with SQLite-backed runtime state:

```bash
npm run validate:language-state-sqlite
```

This uses `node:sqlite` when available, runs both the SQLite snapshot backend and the SQLite repository backend, restarts the API, and verifies roleplay progress, expression memory, feedback, latest summary, learning events, daily packs, ability evidence, progress timelines, and error themes.

The local API and persistence loop can be checked with:

```bash
npm run validate:language-api
```

The real browser interaction smoke can be checked with:

```bash
npm run validate:language-browser
```

This starts a temporary local API and headless Chrome, then verifies dialogue gating, failed and successful gist/substitution attempts, adaptive support changes, mastery analytics, shadowing text fallback, roleplay locking, failed and successful roleplay turns, automatic completion, failed and successful transfer, practice-state persistence, a complete interactive task after API outage, desktop/mobile screenshot pixels, mobile overflow, and English/Japanese practice rendering. If Chrome is not available at the default macOS path, set `CHROME_PATH` or treat the script's `skipped` output as an environment limitation rather than a product failure.

The current language-learning system checks can be run together without rewriting generated seed artifacts:

```bash
npm run validate:language-system
```

The OpenAI roleplay provider can be checked without a real API key by using mock fetch responses:

```bash
npm run validate:openai-roleplay-provider
```

When a real server-side OpenAI key and explicit model are available, run the optional end-to-end provider smoke:

```bash
OPENAI_API_KEY=<secret> \
OPENAI_ROLEPLAY_MODEL=<model> \
npm run smoke:openai-roleplay-e2e
```

This starts temporary local provider/API servers, submits one roleplay, and verifies that provider-backed completion updates task progress, expression memory, and the due review queue. Without a key or model it prints `skipped` and does not call OpenAI.

This checks:

- seed content JSON structure
- seed content to SQLite schema mapping
- SQLite schema/seed load, foreign keys, indexes, and learning-state write smoke
- optional SQLite snapshot and repository API state backends, including restart persistence
- seed content MVP coverage: at least 5 English and 5 Japanese scenarios
- task/dialogue/activity coverage for each scenario
- multi-task scenario coverage for at least 4 high-reuse scenarios
- cross-object references
- prototype HTML mount points and script references
- learner-facing daily session path mount point and rendering hooks
- task filter and daily pack insight mount points
- session summary creation and rendering hooks
- local session history storage and rendering hooks
- backend schema table and column coverage
- seed SQL/static API mock generation
- local API content, daily pack, state persistence, roleplay, expression review, and speech feedback endpoints
- concurrent file-state mutations and reads without partial JSON snapshots
- frontend compact and full progress rendering from `/api/progress` with local fallback
- real browser gated gist, active substitution, adaptive support, mastery analytics, shadowing, multi-turn roleplay, automatic completion, transfer, runtime API outage fallback, screenshot pixels, mobile layout, and language switch smoke
- roleplay provider contract, external HTTP provider success path, and fallback path
- OpenAI roleplay provider safety checks, explicit model configuration, and structured contract output with mock responses
- optional real OpenAI roleplay e2e smoke when server-side credentials are configured
- roleplay completion to expression memory to due-review daily pack loop
- frontend API adapter and speech UI hooks
- frontend roleplay provider, fallback, counterpart message, and contract metadata rendering hooks
- learning engine daily pack generation
- expression memory scheduling
- due review queue behavior
- focused expression review behavior
- expression memory overview mount points
- expression memory filter and detail mount points
- expression memory history entries
- event/debug panel mount points
- offline and server-adapter roleplay feedback behavior

The seed JSON can also be checked directly with:

```bash
/usr/bin/python3 -m json.tool data/language-learning/seed-content-v1.json
```

If a local static server is running, add an HTTP smoke test:

```bash
node scripts/validate-language-prototype.mjs --http http://127.0.0.1:8020
```

In this Codex desktop shell, npm may need an explicit shell:

```bash
npm --script-shell=/bin/zsh run validate:language-prototype -- --http http://127.0.0.1:8020
```

## 5. Next Steps

Recommended next iteration:

1. Run `smoke:openai-roleplay-e2e` with a real `OPENAI_API_KEY` and explicit `OPENAI_ROLEPLAY_MODEL`.
2. Deepen progress analytics with longer-range trends, ability-dimension change curves, and cross-session comparisons while preserving the current API contract.
3. Add account auth after the anonymous local flow feels stable.
4. Add raw audio upload and deeper pronunciation scoring.
5. Add API recovery/sync coverage after offline `localStorage` edits.
