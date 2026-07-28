# Seed Content V1

## 1. Purpose

This document describes the first seed content package for the scenario-driven language learning system.

The machine-readable data lives at:

```text
data/language-learning/seed-content-v1.json
```

Generated backend-ready artifacts live at:

```text
data/language-learning/seed-content-v1.sql
data/language-learning/static-api-content-v1.json
```

Regenerate and validate them with:

```bash
npm run build:language-seed
npm run validate:language-seed-map
```

This first package is intentionally small. Its goal is to prove the content model and re-encounter loop, not to provide full course coverage.

## 2. Scope

Seed content includes:

```text
2 languages
4 domains
10 scenarios
14 tasks
14 dialogues
38 reusable expressions
20 grammar points
74 vocabulary items
4 pronunciation points
28 practice activities
15 re-encounter links
```

Languages:

```text
English: A1-A2
Japanese: N5-N4
```

## 3. Included Scenarios

English:

- `en_daily_coffee_shop`: ordering at a coffee shop
- `en_travel_hotel_checkin`: checking in at a hotel
- `en_travel_station_directions`: asking for directions at a train station
- `en_daily_pharmacy_medicine`: buying medicine at a pharmacy
- `en_daily_restaurant_bill`: ordering food and asking for the bill

Japanese:

- `ja_travel_convenience_store`: buying food at a convenience store
- `ja_daily_restaurant_ordering`: ordering at a restaurant
- `ja_travel_train_station`: asking for the train platform
- `ja_travel_hotel_checkin`: checking in at a hotel
- `ja_daily_cafe_order`: ordering coffee at a cafe

## 4. Design Notes

The seed content emphasizes reusable expressions that can reappear across scenarios.

Examples:

```text
Could I have {item}?
without {noun}
Where is {place}?
Do you have {item}?
Could I get the bill, please?
```

```text
{item}をください。
{te_form}ください。
{item}はいりません。
{place}はどこですか。
予約しています。
持ち帰りでお願いします。
```

This makes re-encounter scheduling possible from the first prototype.

The reviewed English A1 promotion batch now gives every existing English scenario at least 15 A1 vocabulary items and 8 reusable A1 expressions. Promotion provenance and quality gates are documented in `content-promotion-pipeline.md`.

V1 keeps most scenarios as thin slices, while four high-reuse scenarios now have task variants:

- `en_daily_coffee_shop`
- `en_travel_station_directions`
- `ja_travel_convenience_store`
- `ja_daily_cafe_order`

These variants let the learner re-use the same expression family with changed parameters, such as sugar vs. oat milk, asking a platform vs. buying a ticket, or takeout vs. dine-in.

## 5. Authoring Rules

When adding new seed content:

- keep each dialogue short
- attach every important line to expression and grammar refs
- prefer expressions that can transfer to another scenario
- include one practice activity for guided reuse
- include one practice activity for output
- avoid teaching too many new points in one task
