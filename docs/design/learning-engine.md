# Learning Engine Design

## 1. Purpose

The learning engine decides what the learner should do next and why. It connects the content architecture to a natural daily learning experience.

The engine should avoid a rigid lesson list. It should create a rhythm that feels like guided language experience:

```text
review useful language
enter a new situation
understand meaningful input
imitate natural language
use language to complete a task
receive feedback
re-encounter important expressions later
```

## 2. Core Loop

Recommended learning loop:

```text
Assess
  -> Recommend
  -> Encounter
  -> Understand
  -> Imitate
  -> Adapt
  -> Use
  -> Feedback
  -> Update profile
  -> Schedule re-encounter
```

Each step should produce data for the next step.

## 3. Daily Learning Pack

The main user-facing unit should be a small daily pack, not a course chapter.

Example:

```text
Today, 18 minutes:
1. Re-encounter 5 expressions from recent scenarios.
2. Enter one new scenario: ordering at a coffee shop.
3. Shadow 4 useful lines.
4. Complete one roleplay task.
5. Review two feedback points.
```

Recommended structure:

```text
warm_up_review
new_scenario
guided_practice
free_use
feedback_summary
next_hint
```

The pack can be short, but it must always contain both memory and use.

## 4. Activity Types

### Listen Or Read For Gist

Goal: let the learner understand the situation before studying forms.

Inputs:

```text
dialogue
scene prompt
optional image or context card
```

Outputs:

```text
gist answer
confidence rating
unknown words marked by learner
```

### Shadowing

Goal: imitate rhythm, sound, and phrasing.

English focus:

```text
stress
weak forms
linking
intonation
```

Japanese focus:

```text
long vowels
small っ
sentence ending rhythm
pitch awareness
```

Outputs:

```text
audio recording
pronunciation feedback
line-level retry markers
```

### Substitution

Goal: reuse a chunk with new personal or situational content.

Example:

```text
Could I have {item}?
Could I have a latte?
Could I have the bill?
Could I have a window seat?
```

```text
{item}をください。
水をください。
メニューをください。
レシートをください。
```

Outputs:

```text
completed sentence
slot accuracy
naturalness feedback
```

### Roleplay

Goal: complete a communicative task with an AI counterpart.

Inputs:

```text
scenario
task goal
learner role
counterpart role
allowed support level
```

Outputs:

```text
conversation transcript
task completion status
successful expressions
breakdown moments
next recommended expression
```

### Micro Writing

Goal: produce a small written output tied to the scenario.

Examples:

```text
write a short message to confirm a meeting
write a one-line request
write a short self-introduction
```

Outputs:

```text
learner text
corrected version
more natural version
one reusable pattern
```

### Re-encounter Review

Goal: bring back useful expressions in new contexts.

This should not look like a flashcard by default. The preferred format is a mini-situation.

Example:

```text
You are now at a hotel. Ask for a receipt.
Target expression: Could I have {item}?
```

Outputs:

```text
recall success
time to answer
needed hints
new scenario association
```

## 5. User Ability Profile

The profile should be updated after each meaningful activity.

Common dimensions:

```text
listening
speaking
reading
writing
vocabulary_use
grammar_control
pronunciation
interaction
```

English-specific dimensions:

```text
stress_and_rhythm
natural_chunks
sentence_expansion
```

Japanese-specific dimensions:

```text
kana
kanji
particles
verb_forms
politeness_control
```

Each dimension can store:

```text
score
confidence
evidence_count
recent_errors
recent_successes
last_practiced_at
```

Example:

```json
{
  "user_id": "u_001",
  "language": "ja",
  "dimensions": {
    "particles": {
      "score": 0.42,
      "confidence": 0.55,
      "evidence_count": 18,
      "recent_errors": ["に_vs_で", "missing_を"],
      "recent_successes": ["これをください"],
      "last_practiced_at": "2026-06-28"
    }
  }
}
```

## 6. Recommendation Inputs

The recommendation engine should consider:

```text
learner goal
language
current level
ability profile
due re-encounters
recent mistakes
recent scenarios
scenario coverage
available time today
learner preference
fatigue or difficulty signals
```

The system should balance:

```text
new content
review
confidence building
challenge
input
output
```

## 7. Simple MVP Recommendation Rules

The MVP does not need complex machine learning. Start with transparent rules.

Recommended defaults:

```text
daily_pack =
  40% re-encounter review
  35% new scenario input and imitation
  20% output task
  5% feedback recap
```

Rules:

```text
If an expression is high priority and failed twice, schedule it tomorrow in a new scenario.
If a learner succeeds three times across different scenarios, reduce review frequency.
If a grammar point causes repeated errors, add a guided substitution activity before roleplay.
If speaking confidence is low, increase shadowing and constrained output before free roleplay.
If the user has little time, keep review and one useful expression, skip long roleplay.
```

## 8. Re-encounter Scheduling

Re-encounter should track expressions, grammar points, vocabulary items, and pronunciation points.

Recommended schedule:

```text
first success: next day
second success: after 3 days
third success: after 7 days
stable success: after 21 days
failure: next session with more support
```

But the format should vary:

```text
same expression, new scenario
same grammar, different words
same function, more natural wording
same pronunciation point, new line
```

Example:

```text
Day 1: Could I have a latte?
Day 2: Could I have the bill?
Day 5: Could I have a window seat?
Day 12: Could I have your passport?
```

## 9. Feedback Flow

Feedback should be layered so it does not overwhelm the learner.

Recommended levels:

```text
instant hint
task result
one correction
more natural version
next action
```

Example:

```text
You completed the task.
One thing to fix: "I very like coffee" sounds unnatural.
Better: "I really like coffee."
Next: Use "really like" in two preference sentences tomorrow.
```

For roleplay, feedback should evaluate:

```text
task completion
naturalness
key expression use
grammar control
pronunciation or fluency if audio is available
interaction repair
```

## 10. Support Levels

The same task can have different support levels:

```text
Level 1: full model dialogue
Level 2: key expressions visible
Level 3: first word hints
Level 4: no hints
Level 5: unexpected follow-up from AI
```

This creates difficulty growth without needing entirely new content.

Example:

```text
Task: ask for a drink without sugar.

Level 1: Repeat "Could I have an iced latte without sugar?"
Level 2: Use "Could I have..." and "without..."
Level 3: Prompt only shows "iced latte / no sugar"
Level 4: User handles the situation freely.
Level 5: Barista asks an extra question.
```

## 11. Data Events

The app should record learning events, not just final scores.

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

Event fields:

```text
id
user_id
language
event_type
content_refs
skill_refs
result
timestamp
metadata
```

These events become the foundation for recommendation and progress tracking.

## 12. MVP Engine Scope

The first version should implement:

```text
daily learning pack generator
simple ability profile
expression-level re-encounter schedule
scenario-based roleplay prompt
feedback summary
event logging
```

Do not start with a complex adaptive algorithm. Start with rules that can be inspected and improved.

The engine is successful when it can answer:

```text
Why is this item shown today?
What did the learner do with it?
What changed in the learner profile?
When and where should it reappear?
```

