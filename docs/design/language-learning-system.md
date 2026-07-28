# Language Learning System Design

## 1. Direction

The product should not be a rigid memorization app or a question bank. It should be a scenario-driven language learning system that helps learners acquire English and Japanese through meaningful use.

The core experience is:

```text
Encounter language in context
Understand the meaning
Imitate useful expressions
Substitute with personal content
Use the language in a task
Receive targeted feedback
Meet the same expression again in a new scenario
```

The learner should feel that they are gradually living through small language situations, not completing isolated drills.

## 2. Learning Principles

### Context Before Explanation

Users first meet language in a concrete situation. Grammar and vocabulary are explained only after the learner has a reason to care.

Example for Japanese:

```text
温めてください。
袋に入れてください。
ちょっと待ってください。
```

The learner first understands these as requests in a convenience store. Later, the system explains that `てください` is used to ask someone to do something.

Example for English:

```text
I'd like a coffee.
Could I have it iced?
Can I get it without sugar?
```

The learner first uses these to complete an ordering task. Only then does the system reveal the reusable request patterns.

### Repetition Through Re-encounter

The system should avoid making review feel like flashcard labor. Repetition should happen by making the same expression reappear across different scenarios.

```text
Could I have your passport?
Could I have a window seat?
Could I have the bill?
```

```text
写真を撮ってもいいですか。
ここに座ってもいいですか。
カードで払ってもいいですか。
```

This creates a natural form of spaced repetition: learners remember because the expression remains useful in varied situations.

### Feedback Should Lead To The Next Action

Feedback should not merely say right or wrong. It should identify what the learner is trying to express, what is unnatural or incorrect, and what to try next.

Example:

```text
Problem: You said "I very like coffee."
Reason: "Very" does not naturally modify "like" in English.
Better: "I really like coffee."
Next: Practice three preference sentences with "really like".
```

## 3. Content Foundation

The most important foundation is not the UI. It is the way language content is organized, tagged, and reused.

Recommended hierarchy:

```text
Language
  Domain
    Scenario
      Task
        Dialogue
          Expression
          Grammar Pattern
          Vocabulary
          Pronunciation Point
```

Example:

```text
Language: Japanese
Domain: Travel
Scenario: Convenience store
Task: Buy a bento and ask the clerk to heat it
Dialogue: Short clerk/customer exchange
Expressions:
  - これをください
  - 温めてください
  - 袋はいりません
Grammar:
  - を
  - ください
  - て-form + ください
Vocabulary:
  - これ
  - 袋
  - 温める
```

Example:

```text
Language: English
Domain: Daily life
Scenario: Coffee shop
Task: Order a drink and change the option
Dialogue: Short barista/customer exchange
Expressions:
  - I'd like a latte.
  - Could I have it iced?
  - Can I get it without sugar?
Grammar:
  - I'd like...
  - Could I have...?
  - without + noun
Vocabulary:
  - latte
  - iced
  - sugar
```

## 4. Content Metadata

Every content item should be tagged before the system grows large. This is what allows recommendation, review, difficulty control, and skill diagnosis to work later.

Recommended fields:

```text
id
language
level
domain
scenario
task
skill_focus
communication_function
grammar_points
vocabulary_items
pronunciation_points
naturalness_style
prerequisites
reusable_expressions
review_targets
```

Example values:

```text
language: Japanese
level: N5
domain: Travel
scenario: Convenience store
task: Ask for a bento to be heated
skill_focus: speaking
communication_function: request
grammar_points: ["てください", "を"]
naturalness_style: polite_daily
prerequisites: ["hiragana", "basic nouns", "ます-form awareness"]
reusable_expressions: ["〜てください", "〜はいりません"]
review_targets: ["requesting help", "declining politely"]
```

## 5. Learning Unit Structure

A single learning unit should be small and usable in 5 to 15 minutes.

Recommended flow:

1. Enter a scenario.
2. Listen to or read a short natural dialogue.
3. Check global understanding.
4. Extract three to five useful expressions.
5. Imitate with audio or text.
6. Substitute words while keeping the pattern.
7. Complete a task through roleplay or writing.
8. Receive feedback.
9. Schedule future re-encounters.

This flow lets learners move from input to output without feeling that they are memorizing abstract material.

## 6. Language-Specific Focus

### English

English content should emphasize:

- high-frequency chunks: `I'd like`, `Could I`, `It depends`, `I mean`
- stress, weak forms, linking, and rhythm
- practical scenarios: ordering, travel, meetings, social chat, email
- sentence expansion: reason, example, contrast, opinion
- naturalness: avoiding direct translation and stiff textbook phrasing

### Japanese

Japanese content should emphasize:

- hiragana and katakana foundations
- particles such as `は`, `が`, `を`, `に`, `で`, `へ`
- verb forms: `ます`, `て`, `ない`, `た`, `たい`
- polite daily expressions and fixed phrases
- honorific awareness when relevant
- long vowels, small っ, contracted sounds, and pitch awareness
- context-driven omission and natural short responses

## 7. User Ability Model

Users should not have only one overall level. They need a profile across skills.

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

Language-specific dimensions can be added:

```text
English:
  stress_and_rhythm
  sentence_expansion
  natural_chunks

Japanese:
  kana
  kanji
  particles
  verb_forms
  politeness_control
```

External levels can still be shown to users:

- English: CEFR A1, A2, B1, B2, C1
- Japanese: JLPT N5, N4, N3, N2, N1

Internally, the system should track smaller capabilities so recommendations can be precise.

## 8. Recommendation Logic

The recommendation engine should choose the next activity based on:

```text
current goal
current ability profile
recent mistakes
items due for review
scenario coverage
expression reuse opportunities
learner preference
```

The daily plan should feel simple:

```text
Today, 20 minutes:
1. Re-encounter 6 expressions from previous scenarios.
2. Enter one new scenario.
3. Shadow 5 natural lines.
4. Complete one roleplay task.
5. Review feedback and tomorrow's focus.
```

## 9. MVP Scope

The first version should prove the learning model, not cover every language feature.

Recommended scope:

```text
Languages:
  - English
  - Japanese

Levels:
  - English A1-A2
  - Japanese N5-N4

Domains:
  - Travel
  - Daily life
  - Social interaction
  - Study or work basics

Content:
  - 10 core scenarios per language
  - 3 tasks per scenario
  - 1 short dialogue per task
  - 5 reusable expressions per task
  - 1 core grammar pattern per task
```

MVP activities:

```text
scenario dialogue
expression imitation
substitution practice
AI roleplay
short writing or speaking output
feedback
re-encounter review
```

## 10. Key Design Risk

The biggest risk is building many attractive activities before the content model is stable. If content is not tagged and connected well, the system cannot recommend, review, diagnose, or scale.

The project should therefore start by building a small but carefully tagged content base, then layer the user experience on top.

The product should first answer:

```text
How is language organized?
How does a learner meet it?
How does the learner use it?
How does the system bring it back later?
```

Only after these answers are stable should the app expand into more scenarios, languages, and advanced AI features.

