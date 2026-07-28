# MVP Product Plan

## 1. Goal

The MVP should prove one product idea:

```text
A learner can naturally acquire useful English or Japanese through short scenario-based daily sessions, with re-encounter and feedback built into the loop.
```

The first version should not try to become a complete course platform. It should validate:

- scenario-based learning feels natural
- reusable expressions can reappear across situations
- AI feedback can guide the next action
- the system can generate a meaningful daily learning pack

## 2. MVP Positioning

Working product name:

```text
AI Scenario Language Coach
```

User promise:

```text
Practice English or Japanese through small real-life situations.
Learn expressions by using them, meeting them again, and getting focused feedback.
```

The tone should feel like a calm coach, not an exam system.

## 3. Target Users

Initial users:

- Chinese-speaking learners of English or Japanese
- beginner to lower-intermediate level
- learners who dislike rigid memorization
- learners who want to speak, understand, and use language in real situations

Initial levels:

```text
English: A1-A2
Japanese: N5-N4
```

## 4. MVP Scope

### Languages

```text
English
Japanese
```

### Content

Start small but well-tagged:

```text
5 scenarios per language
2 tasks per scenario
1 short dialogue per task
3-5 reusable expressions per task
1 main grammar or usage point per task
1 pronunciation focus where relevant
```

Recommended first English scenarios:

- coffee shop ordering
- hotel check-in
- asking for directions
- meeting a new classmate
- confirming a time

Recommended first Japanese scenarios:

- convenience store purchase
- restaurant ordering
- asking for directions
- self-introduction
- asking permission

### Activities

MVP activity types:

```text
scenario dialogue
gist check
expression explanation
shadowing or repeat-after-me
substitution practice
AI roleplay
feedback summary
re-encounter review
```

## 5. Out Of Scope For MVP

Do not include these in the first version:

- full CEFR or JLPT course coverage
- large grammar encyclopedia
- advanced placement testing
- social features
- teacher dashboard
- gamified leaderboard
- payments
- full speech pronunciation scoring engine
- complex machine-learning recommendation model

The MVP should use simple rules and a carefully curated content base.

## 6. Main Screens

### Onboarding

Purpose: set the learner's starting context.

Fields:

```text
target language
learning goal
current self-rated level
daily time preference
preferred practice mode
```

Recommended goals:

```text
travel
daily conversation
study or work basics
general improvement
```

### Home

Purpose: show today's learning pack.

Example:

```text
Today: 18 minutes

1. Warm-up review: 5 useful expressions
2. New scenario: Coffee shop ordering
3. Shadow 4 lines
4. Roleplay: order an iced latte
5. Feedback: one thing to improve
```

The home screen should emphasize action, not analytics.

### Scenario Session

Purpose: guide the learner through one real-life situation.

Steps:

```text
scene context
short dialogue
gist question
key expressions
guided imitation
substitution
roleplay
feedback
```

### Roleplay

Purpose: let the learner use the language to complete a task.

Roleplay needs:

```text
task goal
AI counterpart role
support level
conversation interface
hint button
end task button
feedback trigger
```

Support levels:

```text
show full expression
show pattern only
show keywords only
free response
unexpected follow-up
```

### Feedback

Purpose: turn performance into the next action.

Feedback should show:

```text
task completion
successful expression
one correction
more natural version
next practice target
```

Example:

```text
You completed the task.
Good: You used "Could I have..." correctly.
Fix: "I want latte" is understandable but abrupt.
Better: "I'd like a latte, please."
Next: Tomorrow you will meet "I'd like..." again at a hotel.
```

### Progress

Purpose: show growth without becoming the main experience.

MVP progress view:

```text
current language
recent scenarios completed
expressions learned
expressions due for re-encounter
skill profile snapshot
recent feedback themes
```

## 7. Core User Flow

### First Day

```text
choose English or Japanese
choose goal and level
receive first daily pack
complete one guided scenario
do one short roleplay
receive feedback
schedule first re-encounter
```

### Returning Day

```text
open home
review due expressions in mini-situations
enter one new or related scenario
practice one output task
receive feedback
update ability profile
schedule next re-encounters
```

## 8. MVP Data Needed

The MVP needs these data groups:

```text
content:
  languages
  domains
  scenarios
  tasks
  dialogues
  expressions
  grammar_points
  vocabulary_items
  pronunciation_points

user:
  profile
  language_goal
  daily_time_preference
  ability_profile

learning:
  daily_packs
  learning_events
  expression_memory_states
  feedback_items
```

## 9. Simple MVP Recommendation

Daily pack generation can start with deterministic rules.

Pseudo-logic:

```text
1. Find expressions due for re-encounter.
2. Pick 3-5 review items.
3. Pick one scenario at the user's level.
4. Prefer scenarios that reuse at least one known expression.
5. Add one guided activity and one output activity.
6. After completion, update memory state and ability evidence.
```

This is enough to create a sense of continuity.

## 10. AI Usage In MVP

AI should be used in focused places:

```text
roleplay counterpart
feedback generation
natural rewrite
hint generation
short explanation
```

AI should not be the source of all curriculum logic in the MVP. The curriculum should come from structured content and rules.

Recommended AI prompt inputs:

```text
language
learner level
scenario
task goal
target expressions
allowed grammar
learner response
feedback style
```

This keeps AI output aligned with the learning path.

## 11. Success Criteria

The MVP is successful if:

- a user can finish a useful session in 10-20 minutes
- the same expression reappears naturally in later sessions
- the user receives feedback that clearly leads to the next action
- the system can explain why it recommended today's pack
- content authors can add a new scenario without changing product logic

## 12. Implementation Phases

### Phase 1: Content And Prototype

Build:

```text
content schema
seed content for English and Japanese
static daily pack
scenario session UI
basic feedback screen
```

Goal: prove the learning feel.

### Phase 2: Learning State

Build:

```text
user profile
learning events
expression memory state
simple daily pack generator
re-encounter scheduling
```

Goal: make sessions connect across days.

### Phase 3: AI Roleplay And Feedback

Build:

```text
AI roleplay
controlled hints
feedback generation
natural rewrite
next action recommendation
```

Goal: make the coach feel responsive.

### Phase 4: Polish And Expansion

Build:

```text
more scenarios
better progress view
audio assets
speech input
pronunciation feedback
mobile-friendly PWA
```

Goal: make it usable as a daily product.

## 13. Design Principle

The first version should feel small but alive.

It is better to have:

```text
10 scenarios that reconnect intelligently
```

than:

```text
200 lessons that never talk to each other
```

