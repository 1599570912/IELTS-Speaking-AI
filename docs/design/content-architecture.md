# Content Architecture

## 1. Purpose

This document defines the content foundation for a scenario-driven language learning system. The goal is to make language content reusable, searchable, recommendable, and suitable for natural re-encounter instead of rigid memorization.

The content model should support:

- English and Japanese in the same system
- scenario-based learning
- difficulty control
- ability diagnosis
- spaced re-encounter
- AI roleplay and feedback
- future expansion to more languages

## 2. Core Object Hierarchy

Recommended hierarchy:

```text
Language
  Domain
    Scenario
      Task
        Dialogue
          Line
        Expression
        Grammar Point
        Vocabulary Item
        Pronunciation Point
        Practice Activity
```

The hierarchy starts from real-life purpose and moves down to linguistic details.

## 3. Object Definitions

### Language

A language package contains language-specific levels, writing systems, pronunciation features, grammar categories, and content rules.

Recommended fields:

```text
id
name
native_name
level_system
supported_skills
language_specific_dimensions
```

Example:

```json
{
  "id": "ja",
  "name": "Japanese",
  "native_name": "日本語",
  "level_system": "JLPT",
  "supported_skills": ["listening", "speaking", "reading", "writing"],
  "language_specific_dimensions": ["kana", "kanji", "particles", "verb_forms", "politeness_control"]
}
```

### Domain

A domain is a broad life area, such as travel, daily life, work, study, or social interaction.

Recommended fields:

```text
id
language
title
description
target_levels
```

### Scenario

A scenario is a concrete situation inside a domain.

Recommended fields:

```text
id
language
domain_id
title
setting
learner_role
counterpart_role
target_levels
communication_goals
scenario_tags
```

Example:

```json
{
  "id": "en_daily_coffee_shop",
  "language": "en",
  "domain_id": "en_daily_life",
  "title": "Ordering at a coffee shop",
  "setting": "A small coffee shop in the morning",
  "learner_role": "customer",
  "counterpart_role": "barista",
  "target_levels": ["A1", "A2"],
  "communication_goals": ["order_item", "change_option", "make_polite_request"],
  "scenario_tags": ["food_drink", "service", "request"]
}
```

### Task

A task is a small communicative goal the learner can complete in a few minutes.

Recommended fields:

```text
id
scenario_id
title
goal
success_criteria
input_mode
output_mode
estimated_minutes
focus_skill
reuse_targets
```

Example:

```json
{
  "id": "en_coffee_order_iced_latte",
  "scenario_id": "en_daily_coffee_shop",
  "title": "Order an iced latte without sugar",
  "goal": "Ask for a drink and change two options politely.",
  "success_criteria": [
    "uses a polite request pattern",
    "names the drink",
    "adds at least one option change"
  ],
  "input_mode": "dialogue",
  "output_mode": "speaking",
  "estimated_minutes": 8,
  "focus_skill": "speaking",
  "reuse_targets": ["could_i_have", "without_noun"]
}
```

### Dialogue

A dialogue is a natural sample interaction for the task. It should be short, useful, and reusable.

Recommended fields:

```text
id
task_id
style
speed
lines
translation
notes
```

Line fields:

```text
speaker
text
translation
audio_ref
expression_refs
grammar_refs
vocabulary_refs
pronunciation_refs
```

### Expression

An expression is a reusable chunk that the learner can use across scenarios.

Recommended fields:

```text
id
language
text
translation
function
formality
level
slots
example_variations
naturalness_notes
review_priority
```

Example:

```json
{
  "id": "en_could_i_have",
  "language": "en",
  "text": "Could I have {item}?",
  "translation": "我可以要……吗？",
  "function": "polite_request",
  "formality": "polite_daily",
  "level": "A1",
  "slots": [
    {
      "name": "item",
      "allowed_types": ["food", "drink", "document", "object"]
    }
  ],
  "example_variations": [
    "Could I have a latte?",
    "Could I have the bill?",
    "Could I have your passport?"
  ],
  "naturalness_notes": "Useful in service situations. Softer than 'Give me...'.",
  "review_priority": "high"
}
```

### Grammar Point

A grammar point should explain form, meaning, and use. It should be attached to real expressions, not taught in isolation.

Recommended fields:

```text
id
language
title
level
form
meaning
usage
common_errors
linked_expressions
linked_scenarios
```

### Vocabulary Item

Vocabulary should be treated as usable language, not just a word and definition.

Recommended fields:

```text
id
language
lemma
surface_forms
reading
part_of_speech
meaning
level
collocations
scenario_refs
example_sentences
```

For Japanese, include `reading`, `kana`, and `kanji_level` when relevant.

### Pronunciation Point

Pronunciation points should be small and tied to real lines.

Recommended fields:

```text
id
language
title
description
level
examples
diagnostic_signal
feedback_template
```

English examples:

- weak form of `could I`
- linking in `Can I get it`
- sentence stress in requests

Japanese examples:

- long vowel
- small っ
- pitch awareness
- polite sentence ending rhythm

### Practice Activity

Practice activities are different ways to reuse the same content.

Recommended activity types:

```text
listen_for_gist
shadowing
substitution
roleplay
dictation
sentence_builder
retelling
micro_writing
re_encounter_review
```

Recommended fields:

```text
id
task_id
type
prompt
input_refs
expected_output
evaluation_rubric
feedback_rules
```

## 4. Metadata Rules

Every content item should be tagged with:

```text
language
level
domain
scenario
communication_function
skill_focus
grammar_points
vocabulary_items
pronunciation_points
prerequisites
reuse_targets
review_priority
naturalness_style
```

Recommended controlled values:

```text
communication_function:
  request
  ask_information
  answer_information
  confirm
  refuse
  apologize
  invite
  explain
  express_preference
  negotiate

naturalness_style:
  textbook
  casual_daily
  polite_daily
  formal
  business

review_priority:
  low
  medium
  high
```

## 5. ID Naming Rules

Use stable readable IDs:

```text
<language>_<domain>_<scenario>
<language>_<scenario>_<task>
<language>_<short_expression_name>
```

Examples:

```text
en_daily_coffee_shop
en_coffee_order_iced_latte
en_could_i_have

ja_travel_convenience_store
ja_convenience_heat_bento
ja_te_kudasai
```

IDs should not include mutable display text. Changing a title should not break references.

## 6. Sample English Content

```json
{
  "scenario": {
    "id": "en_daily_coffee_shop",
    "language": "en",
    "domain_id": "en_daily_life",
    "title": "Ordering at a coffee shop",
    "setting": "A small coffee shop in the morning",
    "learner_role": "customer",
    "counterpart_role": "barista",
    "target_levels": ["A1", "A2"],
    "communication_goals": ["order_item", "change_option", "make_polite_request"]
  },
  "task": {
    "id": "en_coffee_order_iced_latte",
    "scenario_id": "en_daily_coffee_shop",
    "title": "Order an iced latte without sugar",
    "goal": "Ask for a drink and change two options politely.",
    "focus_skill": "speaking",
    "estimated_minutes": 8
  },
  "dialogue": {
    "id": "en_coffee_order_dialogue_01",
    "task_id": "en_coffee_order_iced_latte",
    "style": "polite_daily",
    "speed": "natural_slow",
    "lines": [
      {
        "speaker": "barista",
        "text": "Hi, what can I get for you?",
        "translation": "你好，想点什么？",
        "expression_refs": ["en_what_can_i_get_for_you"]
      },
      {
        "speaker": "learner",
        "text": "Could I have an iced latte?",
        "translation": "我可以要一杯冰拿铁吗？",
        "expression_refs": ["en_could_i_have"],
        "grammar_refs": ["en_could_i_request"]
      },
      {
        "speaker": "barista",
        "text": "Sure. Would you like sugar?",
        "translation": "当然。需要糖吗？"
      },
      {
        "speaker": "learner",
        "text": "No, without sugar, please.",
        "translation": "不用，请不要加糖。",
        "expression_refs": ["en_without_noun"]
      }
    ]
  },
  "expressions": [
    {
      "id": "en_could_i_have",
      "text": "Could I have {item}?",
      "translation": "我可以要……吗？",
      "function": "polite_request",
      "level": "A1",
      "review_priority": "high"
    },
    {
      "id": "en_without_noun",
      "text": "without {noun}",
      "translation": "不要/不加……",
      "function": "change_option",
      "level": "A1",
      "review_priority": "high"
    }
  ]
}
```

## 7. Sample Japanese Content

```json
{
  "scenario": {
    "id": "ja_travel_convenience_store",
    "language": "ja",
    "domain_id": "ja_travel",
    "title": "Buying food at a convenience store",
    "setting": "A convenience store in Japan",
    "learner_role": "customer",
    "counterpart_role": "clerk",
    "target_levels": ["N5", "N4"],
    "communication_goals": ["buy_item", "make_request", "decline_politely"]
  },
  "task": {
    "id": "ja_convenience_heat_bento",
    "scenario_id": "ja_travel_convenience_store",
    "title": "Buy a bento and ask the clerk to heat it",
    "goal": "Buy a bento, ask for heating, and decline a bag.",
    "focus_skill": "speaking",
    "estimated_minutes": 10
  },
  "dialogue": {
    "id": "ja_convenience_heat_bento_dialogue_01",
    "task_id": "ja_convenience_heat_bento",
    "style": "polite_daily",
    "speed": "natural_slow",
    "lines": [
      {
        "speaker": "clerk",
        "text": "いらっしゃいませ。",
        "translation": "欢迎光临。"
      },
      {
        "speaker": "learner",
        "text": "これをください。",
        "translation": "请给我这个。",
        "expression_refs": ["ja_kore_o_kudasai"],
        "grammar_refs": ["ja_particle_o"]
      },
      {
        "speaker": "clerk",
        "text": "温めますか。",
        "translation": "需要加热吗？",
        "expression_refs": ["ja_atatamemasu_ka"]
      },
      {
        "speaker": "learner",
        "text": "はい、温めてください。",
        "translation": "好的，请加热。",
        "expression_refs": ["ja_te_kudasai"],
        "grammar_refs": ["ja_te_form_kudasai"]
      },
      {
        "speaker": "clerk",
        "text": "袋はご利用ですか。",
        "translation": "需要袋子吗？"
      },
      {
        "speaker": "learner",
        "text": "袋はいりません。",
        "translation": "不需要袋子。",
        "expression_refs": ["ja_wa_irimasen"]
      }
    ]
  },
  "expressions": [
    {
      "id": "ja_kore_o_kudasai",
      "text": "これをください。",
      "translation": "请给我这个。",
      "function": "request_item",
      "level": "N5",
      "review_priority": "high"
    },
    {
      "id": "ja_te_kudasai",
      "text": "{te_form}ください。",
      "translation": "请做……",
      "function": "request_action",
      "level": "N5",
      "review_priority": "high"
    },
    {
      "id": "ja_wa_irimasen",
      "text": "{item}はいりません。",
      "translation": "不需要……",
      "function": "decline_politely",
      "level": "N5",
      "review_priority": "medium"
    }
  ]
}
```

## 8. Content Quality Rules

Content should be:

- short enough to finish in one learning session
- useful outside the lesson
- natural for the stated formality level
- connected to at least one reusable expression
- connected to a future re-encounter opportunity
- tagged with prerequisites
- checked for cultural and pragmatic appropriateness

Avoid:

- isolated word lists with no usage context
- grammar explanations without a scenario
- overly long dialogues
- unnatural textbook sentences
- content that teaches too many new points at once

## 9. Build Order

Recommended build order:

1. Define controlled values for language, level, domain, function, and activity type.
2. Create 3 domains per language.
3. Create 10 scenarios per language.
4. Create 3 tasks per scenario.
5. Write one short dialogue per task.
6. Extract expressions, grammar, vocabulary, and pronunciation points.
7. Add review links so expressions can reappear in later scenarios.
8. Build the first recommendation rule from these tags.

The first content base can be small. It must be well connected.

