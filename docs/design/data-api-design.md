# Data And API Design

## 1. Purpose

This document turns the learning system, content architecture, learning engine, and MVP plan into a backend-ready shape.

The goal is to support:

- structured English and Japanese content
- daily learning packs
- re-encounter scheduling
- user ability profiles
- AI roleplay and feedback
- future migration from a local prototype to a production service

## 2. Recommended Backend Shape

For MVP, use a simple service:

```text
Frontend/PWA or mobile app
  -> API server
    -> relational database
    -> AI provider adapter
    -> optional audio storage
```

Recommended stack:

```text
API: FastAPI or Node.js
Database: SQLite for local MVP, PostgreSQL for production
Auth: anonymous local profile first, account auth later
Audio storage: local file or object storage later
AI: adapter layer, not direct frontend calls
```

The API server should own AI keys. The frontend should never call paid AI providers directly.

Current local MVP implementation:

```text
API server: scripts/language-learning-api.mjs
Static frontend: language-learning-prototype.html
Default local state: .runtime/language-learning-state-v1.json
Optional SQLite state: .runtime/language-learning-state-v1.sqlite
Seed SQL artifact: data/language-learning/seed-content-v1.sql
Static table mock: data/language-learning/static-api-content-v1.json
```

The local API defaults to file-backed state so the browser flow is runnable in older Node environments. It also supports two optional SQLite state backends through `LANGUAGE_LEARNING_STATE_BACKEND`:

- `sqlite`: stores the current runtime state as a SQLite snapshot.
- `sqlite_repository`: stores the current API state contract across repository tables, including task progress, expression memory, learning events, session summaries, and roleplay sessions. It also records generated daily pack recommendations in `daily_packs` and derives ability evidence snapshots in `ability_evidence` without changing the `/api/state` response shape.

Use `LANGUAGE_LEARNING_SQLITE_STATE_PATH=<path>` to choose the SQLite file. Both SQLite modes preserve the current `/api/state` response shape.

The first SQLite schema draft lives at:

```text
data/language-learning/schema-v1.sql
```

It can be checked with:

```bash
npm run validate:language-schema
npm run validate:language-seed-map
npm run validate:language-sqlite
npm run validate:language-state-sqlite
npm run validate:language-api
```

`validate:language-sqlite` creates a temporary SQLite database from `schema-v1.sql`, loads `seed-content-v1.sql`, verifies seed row counts, checks foreign keys and JSON columns, confirms key indexes, and writes a small learning-state smoke covering users, ability evidence, task progress, expression memory, daily packs, events, session summaries, and roleplay sessions.

`validate:language-state-sqlite` starts the real local API with both SQLite state backends, completes a roleplay, updates expression review memory, generates a daily pack, restarts the server, and verifies state can be read back from the same SQLite file. It also verifies that `/api/progress` can summarize completed tasks, tracked expressions, ability evidence, date-level activity timeline, recurring error themes, recent activity, and the next action from both SQLite state modes. For `sqlite_repository`, it checks that the data landed in repository tables rather than a runtime snapshot, including generated `daily_packs` and derived `ability_evidence` rows. It safely skips on Node runtimes that do not expose `node:sqlite`.

## 3. Data Groups

Core groups:

```text
content
user_profile
learning_state
learning_events
ai_sessions
feedback
```

Content is mostly authored and versioned. Learning state is user-specific and changes every session.

## 4. Content Tables

### languages

```text
id
name
native_name
level_system
supported_skills_json
language_specific_dimensions_json
created_at
updated_at
```

### domains

```text
id
language_id
title
description
target_levels_json
sort_order
created_at
updated_at
```

### scenarios

```text
id
language_id
domain_id
title
setting
learner_role
counterpart_role
target_levels_json
communication_goals_json
scenario_tags_json
created_at
updated_at
```

### tasks

```text
id
scenario_id
title
goal
success_criteria_json
input_mode
output_mode
estimated_minutes
focus_skill
reuse_targets_json
sort_order
created_at
updated_at
```

### dialogues

```text
id
task_id
style
speed
translation
notes
created_at
updated_at
```

### dialogue_lines

```text
id
dialogue_id
speaker
text
translation
audio_ref
expression_refs_json
grammar_refs_json
vocabulary_refs_json
pronunciation_refs_json
sort_order
created_at
updated_at
```

### practice_activities

```text
id
task_id
type
prompt
input_refs_json
expected_output
evaluation_rubric_json
sort_order
created_at
updated_at
```

### expressions

```text
id
language_id
text
translation
function
formality
level
slots_json
example_variations_json
naturalness_notes
review_priority
created_at
updated_at
```

### grammar_points

```text
id
language_id
title
level
form
meaning
usage
common_errors_json
linked_expressions_json
linked_scenarios_json
created_at
updated_at
```

### vocabulary_items

```text
id
language_id
lemma
surface_forms_json
reading
part_of_speech
meaning
level
collocations_json
scenario_refs_json
example_sentences_json
created_at
updated_at
```

### pronunciation_points

```text
id
language_id
title
description
level
examples_json
diagnostic_signal
feedback_template
created_at
updated_at
```

## 5. User And Learning Tables

### users

MVP can support anonymous users with a local generated ID. Later this can become account-based.

```text
id
display_name
preferred_ui_language
created_at
updated_at
```

### user_language_profiles

```text
id
user_id
language_id
goal
self_rated_level
daily_time_minutes
preferred_practice_modes_json
current_level_label
created_at
updated_at
```

### ability_profiles

Store one row per ability dimension.

```text
id
user_id
language_id
dimension
score
confidence
evidence_count
recent_errors_json
recent_successes_json
last_practiced_at
created_at
updated_at
```

### expression_memory_states

This drives re-encounter scheduling.

```text
id
user_id
language_id
expression_id
status
strength
success_count
failure_count
last_seen_at
next_due_at
last_scenario_id
created_at
updated_at
```

Recommended status values:

```text
new
learning
reviewing
stable
needs_support
```

### daily_packs

```text
id
user_id
language_id
pack_date
estimated_minutes
status
reason
items_json
created_at
updated_at
```

Recommended status values:

```text
planned
in_progress
completed
skipped
```

### learning_events

Record behavior, not just final results.

```text
id
user_id
language_id
event_type
content_refs_json
skill_refs_json
result_json
metadata_json
created_at
```

Recommended event types:

```text
content_viewed
gist_answered
shadowing_recorded
substitution_completed
roleplay_turn_completed
feedback_given
expression_succeeded
expression_failed
grammar_error_detected
re_encounter_scheduled
daily_pack_completed
```

### feedback_items

```text
id
user_id
language_id
source_event_id
task_id
type
message
better_version
next_action
linked_expression_id
linked_grammar_id
created_at
```

## 6. AI Session Tables

### ai_roleplay_sessions

```text
id
user_id
language_id
scenario_id
task_id
support_level
status
system_prompt_snapshot
target_expressions_json
allowed_grammar_json
started_at
ended_at
created_at
updated_at
```

### ai_roleplay_messages

```text
id
session_id
role
content
metadata_json
created_at
```

Recommended roles:

```text
system
assistant
user
tool
feedback
```

## 7. API Boundaries

### Content APIs

```text
GET /api/languages
GET /api/languages/{languageId}/domains
GET /api/scenarios?language=ja&level=N5
GET /api/scenarios/{scenarioId}
GET /api/tasks/{taskId}
GET /api/expressions/{expressionId}
```

### User APIs

```text
POST /api/users
GET /api/users/{userId}
POST /api/users/{userId}/language-profiles
GET /api/users/{userId}/language-profiles/{languageId}
GET /api/users/{userId}/ability-profile?language=ja
GET /api/progress?language=ja
```

The local MVP `GET /api/progress` endpoint is a read-only progress summary. It preserves `/api/state` unchanged and returns task completion, expression memory pressure, ability evidence, date-level activity timeline, recurring error themes, recent activity, and one next-action hint. File and SQLite snapshot backends derive the summary from runtime state; `sqlite_repository` also reads `ability_evidence` rows.

### Daily Pack APIs

```text
POST /api/users/{userId}/daily-packs/generate
GET /api/users/{userId}/daily-packs/today?language=ja
POST /api/daily-packs/{packId}/start
POST /api/daily-packs/{packId}/complete
```

### Learning Event APIs

```text
POST /api/learning-events
GET /api/users/{userId}/learning-events?language=ja
```

### Review APIs

```text
GET /api/users/{userId}/reviews/due?language=ja
POST /api/users/{userId}/reviews/{expressionId}/result
```

### Roleplay APIs

```text
POST /api/roleplay/sessions
POST /api/roleplay/sessions/{sessionId}/messages
POST /api/roleplay/sessions/{sessionId}/finish
GET /api/roleplay/sessions/{sessionId}/feedback
```

## 8. Daily Pack Generation Contract

Request:

```json
{
  "user_id": "u_001",
  "language_id": "ja",
  "date": "2026-06-28",
  "available_minutes": 20
}
```

Response:

```json
{
  "pack_id": "pack_001",
  "language_id": "ja",
  "estimated_minutes": 18,
  "reason": "Review two due expressions and enter a new convenience store task that reuses request patterns.",
  "items": [
    {
      "type": "re_encounter_review",
      "expression_id": "ja_te_kudasai",
      "scenario_id": "ja_travel_convenience_store"
    },
    {
      "type": "scenario_session",
      "scenario_id": "ja_travel_convenience_store",
      "task_id": "ja_convenience_heat_bento"
    },
    {
      "type": "roleplay",
      "task_id": "ja_convenience_heat_bento",
      "support_level": 2
    }
  ]
}
```

## 9. Roleplay AI Contract

The backend should assemble provider requests from structured data. The local MVP now routes `/api/roleplay` through a provider boundary in `scripts/language-learning-api.mjs`.

Current provider options:

```text
Default: server_rule_based
Optional external HTTP: set LANGUAGE_LEARNING_ROLEPLAY_PROVIDER=http
External endpoint: set LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT
External API key: set LANGUAGE_LEARNING_ROLEPLAY_API_KEY
OpenAI provider endpoint: scripts/openai-roleplay-provider.mjs
```

The API key stays server-side. If the external provider fails, the API falls back to `server_rule_based` and reports `providerFallbackFrom`.

For OpenAI-backed roleplay, run the provider as a separate local service:

```bash
OPENAI_API_KEY=<secret> \
OPENAI_ROLEPLAY_MODEL=<model> \
npm run start:openai-roleplay-provider
```

Then point the language API at it:

```bash
LANGUAGE_LEARNING_ROLEPLAY_PROVIDER=http \
LANGUAGE_LEARNING_ROLEPLAY_ENDPOINT=http://127.0.0.1:8024/roleplay \
npm run start:language-api
```

The OpenAI provider uses the Responses API with `store: false` and Structured Outputs via `text.format`. It requires an explicit `OPENAI_ROLEPLAY_MODEL` or `OPENAI_MODEL`; there is no hard-coded model default.

For a real end-to-end smoke, use:

```bash
OPENAI_API_KEY=<secret> \
OPENAI_ROLEPLAY_MODEL=<model> \
npm run smoke:openai-roleplay-e2e
```

This command uses temporary local servers and temporary state, then verifies that provider-backed roleplay completion updates task progress, expression memory, and the due review queue. If the key or model is missing, it skips without calling OpenAI.

Provider request contract:

```json
{
  "contractVersion": "roleplay_feedback_v1",
  "language": "en",
  "learnerLevel": "A1",
  "scenario": {
    "id": "en_daily_coffee_shop",
    "title": "Ordering at a coffee shop",
    "setting": "A small coffee shop in the morning",
    "learnerRole": "customer",
    "counterpartRole": "barista",
    "communicationGoals": ["order_item", "change_option", "make_polite_request"]
  },
  "task": {
    "id": "en_coffee_order_iced_latte",
    "title": "Order an iced latte without sugar",
    "goal": "Ask for a drink and change two options politely.",
    "successCriteria": ["uses a polite request pattern"],
    "focusSkill": "speaking",
    "reuseTargets": ["en_could_i_have", "en_without_noun"]
  },
  "dialogue": {
    "id": "en_coffee_order_iced_latte_dialogue",
    "lines": []
  },
  "activities": [],
  "targetExpressions": [],
  "learnerResponse": "Could I have an iced latte without sugar, please?"
}
```

Provider response contract:

```json
{
  "task_completed": true,
  "successes": ["You completed the order politely."],
  "corrections": [
    {
      "issue": "Add the option in one smooth sentence.",
      "better": "Could I have an iced latte without sugar, please?",
      "linked_expression_id": "en_without_noun"
    }
  ],
  "better_version": "Could I have an iced latte without sugar, please?",
  "next_action": "Reuse \"Could I have...\" in the next service scenario.",
  "counterpart_message": "Sure. One iced latte without sugar.",
  "hint": "",
  "task_progress": "completed"
}
```

The model should not freely change the curriculum. It should stay inside the scenario and target expressions.

## 10. Feedback Contract

Feedback generation request:

```json
{
  "language_id": "en",
  "task_id": "en_coffee_order_iced_latte",
  "learner_output": "I want latte no sugar.",
  "target_expressions": ["en_could_i_have", "en_without_noun"],
  "learner_level": "A1",
  "feedback_style": "short_actionable"
}
```

Feedback response:

```json
{
  "task_completed": true,
  "successes": [
    "You communicated the drink and the no-sugar request."
  ],
  "corrections": [
    {
      "issue": "The request sounds abrupt.",
      "better": "Could I have a latte without sugar, please?",
      "linked_expression_id": "en_could_i_have"
    }
  ],
  "next_action": "Practice 'Could I have...' in another service situation tomorrow."
}
```

## 11. MVP Data Strategy

Use JSON fields early where flexibility matters:

```text
target_levels_json
communication_goals_json
expression_refs_json
input_refs_json
evaluation_rubric_json
items_json
recent_errors_json
metadata_json
```

Normalize stable entities:

```text
languages
domains
scenarios
tasks
dialogues
dialogue_lines
practice_activities
expressions
users
learning_events
memory_states
```

This keeps the MVP fast to build while preserving a path to stricter schemas later.

## 12. Security And Privacy Notes

MVP privacy rules:

- keep API keys server-side
- avoid storing raw audio unless needed
- store transcripts only when useful for feedback or progress
- allow users to delete their learning data
- separate authored content from user-generated content
- log AI prompt snapshots for debugging, but avoid storing sensitive personal details

## 13. Build Order

Recommended backend build order:

1. Create content tables and seed first scenarios. Done as schema plus generated SQL/static table mock.
2. Create anonymous user profiles. Done for local user state.
3. Implement daily pack generation with simple rules. Done in shared engine and local API.
4. Record learning events. Done in file-backed local API state.
5. Implement expression memory state and due review. Done in shared engine and local API.
6. Add AI roleplay session APIs. Done as a server-side rule-based adapter; replace provider later.
7. Add feedback generation APIs. Done for roleplay and speech transcript hints.
8. Add progress summary API. Done as `GET /api/progress`, covering task completion, expression memory pressure, ability evidence, date-level timeline, recurring error themes, recent activity, and next action. Add richer long-range analytics later.

## 14. Key Design Principle

The backend should make the learning reason visible.

Every recommended item should be able to answer:

```text
Why this?
Why now?
What does it reuse?
What should happen after completion?
```
