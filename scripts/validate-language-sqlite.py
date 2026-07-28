import json
import sqlite3
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data" / "language-learning"
SCHEMA_PATH = DATA_DIR / "schema-v1.sql"
SEED_SQL_PATH = DATA_DIR / "seed-content-v1.sql"
SEED_JSON_PATH = DATA_DIR / "seed-content-v1.json"


def assert_true(condition, message):
    if not condition:
        raise AssertionError(message)


def table_count(connection, table_name):
    return connection.execute(f"SELECT COUNT(*) FROM {table_name}").fetchone()[0]


def expected_content_counts(seed):
    return {
        "languages": len(seed["languages"]),
        "domains": len(seed["domains"]),
        "scenarios": len(seed["scenarios"]),
        "tasks": len(seed["tasks"]),
        "dialogues": len(seed["dialogues"]),
        "dialogue_lines": sum(len(dialogue.get("lines", [])) for dialogue in seed["dialogues"]),
        "expressions": len(seed["expressions"]),
        "grammar_points": len(seed["grammar_points"]),
        "vocabulary_items": len(seed["vocabulary_items"]),
        "pronunciation_points": len(seed["pronunciation_points"]),
        "practice_activities": len(seed["practice_activities"]),
        "re_encounter_links": len(seed["re_encounter_links"]),
    }


def assert_json_columns(connection, table_names):
    for table_name in table_names:
        columns = connection.execute(f"PRAGMA table_info({table_name})").fetchall()
        json_columns = [column[1] for column in columns if column[1].endswith("_json")]
        for column_name in json_columns:
            values = connection.execute(f"SELECT {column_name} FROM {table_name}").fetchall()
            for (value,) in values:
                json.loads(value)


def assert_index_exists(connection, index_name):
    row = connection.execute(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?",
        (index_name,),
    ).fetchone()
    assert_true(row, f"missing expected index: {index_name}")


def insert_learning_state_smoke(connection):
    user_id = "local_sqlite_validation"
    task_id = "en_coffee_order_iced_latte"
    expression_id = "en_could_i_have"
    language_id = "en"

    connection.execute(
        "INSERT INTO users (id, display_name, auth_provider) VALUES (?, ?, ?)",
        (user_id, "SQLite validation learner", "anonymous"),
    )
    connection.execute(
        """
        INSERT INTO user_language_profiles
          (id, user_id, language_id, target_level, current_level, learning_goals_json)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            "profile_sqlite_validation_en",
            user_id,
            language_id,
            "A2",
            "A1",
            json.dumps(["travel", "daily_conversation"]),
        ),
    )
    connection.execute(
        """
        INSERT INTO ability_evidence
          (id, user_id, language_id, dimension, score, confidence, evidence_count, recent_successes_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "ability_sqlite_validation_speaking",
            user_id,
            language_id,
            "speaking",
            0.42,
            0.6,
            1,
            json.dumps(["Could I have an iced latte without sugar, please?"]),
        ),
    )
    connection.execute(
        """
        INSERT INTO task_progress_states
          (id, user_id, language_id, task_id, status, completed_at, expressions_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "progress_sqlite_validation_en_coffee",
            user_id,
            language_id,
            task_id,
            "completed",
            "2026-07-06T00:00:00.000Z",
            json.dumps([expression_id, "en_without_noun"]),
        ),
    )
    connection.execute(
        """
        INSERT INTO expression_memory_states
          (id, user_id, language_id, expression_id, status, strength, success_count,
           failure_count, last_seen_at, next_due_at, last_task_id, last_scenario_id, history_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "memory_sqlite_validation_en_could_i_have",
            user_id,
            language_id,
            expression_id,
            "learning",
            0.28,
            1,
            0,
            "2026-07-06T00:00:00.000Z",
            "2026-07-07T00:00:00.000Z",
            task_id,
            "en_daily_coffee_shop",
            json.dumps([{"kind": "task_completed", "taskId": task_id, "success": True}]),
        ),
    )
    connection.execute(
        """
        INSERT INTO daily_packs
          (id, user_id, language_id, pack_date, estimated_minutes, reason, items_json, reviews_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "pack_sqlite_validation_en",
            user_id,
            language_id,
            "2026-07-06",
            18,
            "SQLite validation pack.",
            json.dumps([{"type": "scenario_session", "task_id": task_id}]),
            json.dumps([{"expression_id": expression_id}]),
        ),
    )
    connection.execute(
        """
        INSERT INTO learning_events
          (id, user_id, language_id, event_type, content_refs_json, result_json)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            "event_sqlite_validation_roleplay",
            user_id,
            language_id,
            "roleplay_ai_submitted",
            json.dumps({"taskId": task_id, "expressionId": expression_id}),
            json.dumps({"taskCompleted": True}),
        ),
    )
    connection.execute(
        """
        INSERT INTO session_summaries
          (id, user_id, language_id, task_id, source, completed_at, expression_ids_json, review_plan_json, is_latest)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "summary_sqlite_validation_roleplay",
            user_id,
            language_id,
            task_id,
            "roleplay_completion",
            "2026-07-06T00:00:00.000Z",
            json.dumps([expression_id]),
            json.dumps([{"expressionId": expression_id, "nextDueAt": "2026-07-07T00:00:00.000Z"}]),
            1,
        ),
    )
    connection.execute(
        """
        INSERT INTO roleplay_sessions
          (id, user_id, language_id, task_id, response_text, result_json, speech_json, task_completed)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "roleplay_sqlite_validation_en",
            user_id,
            language_id,
            task_id,
            "Could I have an iced latte without sugar, please?",
            json.dumps({"provider": "external_ai_http", "taskCompleted": True}),
            json.dumps({"provider": "browser_speech_api_transcript", "available": True}),
            1,
        ),
    )

    due_rows = connection.execute(
        """
        SELECT expressions.text
        FROM expression_memory_states
        JOIN expressions ON expressions.id = expression_memory_states.expression_id
        WHERE expression_memory_states.user_id = ?
          AND expression_memory_states.language_id = ?
          AND expression_memory_states.next_due_at <= ?
        """,
        (user_id, language_id, "2026-07-07T00:00:00.000Z"),
    ).fetchall()
    assert_true(
        due_rows and due_rows[0][0] == "Could I have {item}?",
        "due expression query should return the seeded expression text",
    )

    try:
        connection.execute(
            """
            INSERT INTO expression_memory_states
              (id, user_id, language_id, expression_id, status)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                "memory_sqlite_validation_missing_expression",
                user_id,
                language_id,
                "missing_expression_id",
                "learning",
            ),
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("foreign key enforcement should reject missing expression references")


def main():
    seed = json.loads(SEED_JSON_PATH.read_text(encoding="utf-8"))
    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    seed_sql = SEED_SQL_PATH.read_text(encoding="utf-8")
    expected_counts = expected_content_counts(seed)

    with tempfile.TemporaryDirectory(prefix="language-learning-sqlite-") as temp_dir:
        db_path = Path(temp_dir) / "language-learning.sqlite"
        connection = sqlite3.connect(db_path)
        try:
            connection.execute("PRAGMA foreign_keys = ON")
            connection.executescript(schema_sql)
            connection.executescript(seed_sql)

            tables = connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
            ).fetchall()
            assert_true(len(tables) == 21, f"expected 21 tables, found {len(tables)}")

            for table_name, expected_count in expected_counts.items():
                actual_count = table_count(connection, table_name)
                assert_true(
                    actual_count == expected_count,
                    f"{table_name} should have {expected_count} rows, found {actual_count}",
                )

            foreign_key_violations = connection.execute("PRAGMA foreign_key_check").fetchall()
            assert_true(not foreign_key_violations, f"foreign key violations: {foreign_key_violations}")

            assert_json_columns(connection, expected_counts.keys())

            for index_name in [
                "idx_tasks_scenario_id",
                "idx_dialogues_task_id",
                "idx_dialogue_lines_dialogue_id",
                "idx_expressions_language_id",
                "idx_practice_activities_task_id",
                "idx_task_progress_user_task",
                "idx_memory_due",
                "idx_learning_events_user_created",
                "idx_session_summaries_user_completed",
            ]:
                assert_index_exists(connection, index_name)

            insert_learning_state_smoke(connection)
            assert_json_columns(
                connection,
                list(expected_counts.keys())
                + [
                    "task_progress_states",
                    "expression_memory_states",
                    "daily_packs",
                    "learning_events",
                    "session_summaries",
                    "roleplay_sessions",
                ],
            )
            connection.commit()
        finally:
            connection.close()

    content_rows = sum(expected_counts.values())
    print(
        "sqlite seed ok - "
        f"21 tables created, {content_rows} content rows loaded, "
        "9 learning-state writes checked"
    )


if __name__ == "__main__":
    main()
