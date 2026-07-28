PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS languages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  native_name TEXT NOT NULL,
  level_system TEXT NOT NULL,
  supported_skills_json TEXT NOT NULL,
  language_specific_dimensions_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS domains (
  id TEXT PRIMARY KEY,
  language_id TEXT NOT NULL REFERENCES languages(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  target_levels_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS scenarios (
  id TEXT PRIMARY KEY,
  language_id TEXT NOT NULL REFERENCES languages(id),
  domain_id TEXT NOT NULL REFERENCES domains(id),
  title TEXT NOT NULL,
  setting TEXT NOT NULL DEFAULT '',
  learner_role TEXT NOT NULL DEFAULT '',
  counterpart_role TEXT NOT NULL DEFAULT '',
  target_levels_json TEXT NOT NULL,
  communication_goals_json TEXT NOT NULL,
  scenario_tags_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  scenario_id TEXT NOT NULL REFERENCES scenarios(id),
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  success_criteria_json TEXT NOT NULL,
  input_mode TEXT NOT NULL,
  output_mode TEXT NOT NULL,
  estimated_minutes INTEGER NOT NULL,
  focus_skill TEXT NOT NULL,
  reuse_targets_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dialogues (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  style TEXT NOT NULL,
  speed TEXT NOT NULL,
  translation TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dialogue_lines (
  id TEXT PRIMARY KEY,
  dialogue_id TEXT NOT NULL REFERENCES dialogues(id),
  speaker TEXT NOT NULL,
  text TEXT NOT NULL,
  translation TEXT NOT NULL DEFAULT '',
  audio_ref TEXT,
  expression_refs_json TEXT NOT NULL DEFAULT '[]',
  grammar_refs_json TEXT NOT NULL DEFAULT '[]',
  vocabulary_refs_json TEXT NOT NULL DEFAULT '[]',
  pronunciation_refs_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS expressions (
  id TEXT PRIMARY KEY,
  language_id TEXT NOT NULL REFERENCES languages(id),
  text TEXT NOT NULL,
  translation TEXT NOT NULL,
  function TEXT NOT NULL,
  formality TEXT NOT NULL,
  level TEXT NOT NULL,
  slots_json TEXT NOT NULL DEFAULT '[]',
  example_variations_json TEXT NOT NULL DEFAULT '[]',
  naturalness_notes TEXT NOT NULL DEFAULT '',
  review_priority TEXT NOT NULL DEFAULT 'medium',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS grammar_points (
  id TEXT PRIMARY KEY,
  language_id TEXT NOT NULL REFERENCES languages(id),
  title TEXT NOT NULL,
  level TEXT NOT NULL,
  form TEXT NOT NULL,
  meaning TEXT NOT NULL,
  usage TEXT NOT NULL,
  common_errors_json TEXT NOT NULL DEFAULT '[]',
  linked_expressions_json TEXT NOT NULL DEFAULT '[]',
  linked_scenarios_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS vocabulary_items (
  id TEXT PRIMARY KEY,
  language_id TEXT NOT NULL REFERENCES languages(id),
  lemma TEXT NOT NULL,
  surface_forms_json TEXT NOT NULL DEFAULT '[]',
  reading TEXT,
  part_of_speech TEXT NOT NULL,
  meaning TEXT NOT NULL,
  level TEXT NOT NULL,
  collocations_json TEXT NOT NULL DEFAULT '[]',
  scenario_refs_json TEXT NOT NULL DEFAULT '[]',
  example_sentences_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pronunciation_points (
  id TEXT PRIMARY KEY,
  language_id TEXT NOT NULL REFERENCES languages(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  level TEXT NOT NULL,
  examples_json TEXT NOT NULL DEFAULT '[]',
  diagnostic_signal TEXT NOT NULL DEFAULT '',
  feedback_template TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS practice_activities (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  type TEXT NOT NULL,
  prompt TEXT NOT NULL,
  input_refs_json TEXT NOT NULL DEFAULT '[]',
  expected_output TEXT NOT NULL DEFAULT '',
  evaluation_rubric_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS re_encounter_links (
  id TEXT PRIMARY KEY,
  expression_id TEXT NOT NULL REFERENCES expressions(id),
  source_scenario_id TEXT NOT NULL REFERENCES scenarios(id),
  future_scenario_ids_json TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT 'Local learner',
  auth_provider TEXT NOT NULL DEFAULT 'anonymous',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_language_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  language_id TEXT NOT NULL REFERENCES languages(id),
  target_level TEXT NOT NULL,
  current_level TEXT NOT NULL,
  learning_goals_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, language_id)
);

CREATE TABLE IF NOT EXISTS ability_evidence (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  language_id TEXT NOT NULL REFERENCES languages(id),
  dimension TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  confidence REAL NOT NULL DEFAULT 0,
  evidence_count INTEGER NOT NULL DEFAULT 0,
  recent_errors_json TEXT NOT NULL DEFAULT '[]',
  recent_successes_json TEXT NOT NULL DEFAULT '[]',
  last_practiced_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS task_progress_states (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  language_id TEXT NOT NULL REFERENCES languages(id),
  task_id TEXT NOT NULL REFERENCES tasks(id),
  status TEXT NOT NULL DEFAULT 'completed',
  completed_at TEXT NOT NULL,
  expressions_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, task_id)
);

CREATE TABLE IF NOT EXISTS expression_memory_states (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  language_id TEXT NOT NULL REFERENCES languages(id),
  expression_id TEXT NOT NULL REFERENCES expressions(id),
  status TEXT NOT NULL,
  strength REAL NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT,
  next_due_at TEXT,
  last_task_id TEXT REFERENCES tasks(id),
  last_scenario_id TEXT REFERENCES scenarios(id),
  history_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, expression_id)
);

CREATE TABLE IF NOT EXISTS daily_packs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  language_id TEXT NOT NULL REFERENCES languages(id),
  pack_date TEXT NOT NULL,
  estimated_minutes INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned',
  reason TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL,
  reviews_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS learning_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  language_id TEXT NOT NULL REFERENCES languages(id),
  event_type TEXT NOT NULL,
  content_refs_json TEXT NOT NULL DEFAULT '{}',
  skill_refs_json TEXT NOT NULL DEFAULT '[]',
  result_json TEXT NOT NULL DEFAULT '{}',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS session_summaries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  language_id TEXT NOT NULL REFERENCES languages(id),
  task_id TEXT NOT NULL REFERENCES tasks(id),
  source TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  expression_ids_json TEXT NOT NULL DEFAULT '[]',
  review_plan_json TEXT NOT NULL DEFAULT '[]',
  is_latest INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS roleplay_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  language_id TEXT NOT NULL REFERENCES languages(id),
  task_id TEXT NOT NULL REFERENCES tasks(id),
  response_text TEXT NOT NULL DEFAULT '',
  result_json TEXT NOT NULL DEFAULT '{}',
  speech_json TEXT NOT NULL DEFAULT '{}',
  task_completed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tasks_scenario_id ON tasks(scenario_id);
CREATE INDEX IF NOT EXISTS idx_dialogues_task_id ON dialogues(task_id);
CREATE INDEX IF NOT EXISTS idx_dialogue_lines_dialogue_id ON dialogue_lines(dialogue_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_expressions_language_id ON expressions(language_id);
CREATE INDEX IF NOT EXISTS idx_practice_activities_task_id ON practice_activities(task_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_task_progress_user_task ON task_progress_states(user_id, task_id);
CREATE INDEX IF NOT EXISTS idx_memory_due ON expression_memory_states(user_id, language_id, next_due_at);
CREATE INDEX IF NOT EXISTS idx_learning_events_user_created ON learning_events(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_session_summaries_user_completed ON session_summaries(user_id, completed_at);
