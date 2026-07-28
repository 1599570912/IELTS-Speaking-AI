import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const schemaPath = path.join(root, 'data/language-learning/schema-v1.sql');
const schema = await readFile(schemaPath, 'utf8');

const requiredTables = {
  languages: ['id', 'name', 'native_name', 'level_system', 'supported_skills_json'],
  domains: ['id', 'language_id', 'title', 'target_levels_json'],
  scenarios: ['id', 'language_id', 'domain_id', 'title', 'communication_goals_json', 'scenario_tags_json'],
  tasks: ['id', 'scenario_id', 'title', 'goal', 'reuse_targets_json', 'estimated_minutes'],
  dialogues: ['id', 'task_id', 'style', 'speed'],
  dialogue_lines: ['id', 'dialogue_id', 'speaker', 'text', 'expression_refs_json', 'grammar_refs_json'],
  expressions: ['id', 'language_id', 'text', 'translation', 'function', 'review_priority'],
  grammar_points: ['id', 'language_id', 'title', 'linked_expressions_json', 'linked_scenarios_json'],
  vocabulary_items: ['id', 'language_id', 'lemma', 'surface_forms_json', 'scenario_refs_json'],
  pronunciation_points: ['id', 'language_id', 'title', 'examples_json'],
  practice_activities: ['id', 'task_id', 'type', 'prompt', 'input_refs_json', 'expected_output', 'evaluation_rubric_json'],
  re_encounter_links: ['id', 'expression_id', 'source_scenario_id', 'future_scenario_ids_json'],
  users: ['id', 'display_name', 'auth_provider'],
  user_language_profiles: ['id', 'user_id', 'language_id', 'target_level', 'current_level'],
  ability_evidence: ['id', 'user_id', 'language_id', 'dimension', 'score', 'confidence'],
  task_progress_states: ['id', 'user_id', 'language_id', 'task_id', 'status', 'completed_at', 'expressions_json'],
  expression_memory_states: ['id', 'user_id', 'language_id', 'expression_id', 'status', 'strength', 'next_due_at', 'last_task_id', 'history_json'],
  daily_packs: ['id', 'user_id', 'language_id', 'pack_date', 'items_json', 'reviews_json'],
  learning_events: ['id', 'user_id', 'language_id', 'event_type', 'content_refs_json', 'result_json'],
  session_summaries: ['id', 'user_id', 'language_id', 'task_id', 'source', 'completed_at', 'expression_ids_json', 'review_plan_json', 'is_latest'],
  roleplay_sessions: ['id', 'user_id', 'language_id', 'task_id', 'response_text', 'result_json', 'speech_json', 'task_completed']
};

const requiredIndexes = [
  'idx_tasks_scenario_id',
  'idx_dialogues_task_id',
  'idx_dialogue_lines_dialogue_id',
  'idx_expressions_language_id',
  'idx_practice_activities_task_id',
  'idx_task_progress_user_task',
  'idx_memory_due',
  'idx_learning_events_user_created',
  'idx_session_summaries_user_completed'
];

function parseTables(source) {
  const tables = new Map();
  const createTablePattern = /CREATE TABLE IF NOT EXISTS\s+([a-z_]+)\s*\(([\s\S]*?)\);/gi;
  let match;
  while ((match = createTablePattern.exec(source))) {
    const [, tableName, body] = match;
    const columns = body
      .split('\n')
      .map((line) => line.trim().replace(/,$/, ''))
      .filter(Boolean)
      .filter((line) => !/^(PRIMARY|FOREIGN|UNIQUE|CHECK)\b/i.test(line))
      .map((line) => line.split(/\s+/)[0]);
    tables.set(tableName, new Set(columns));
  }
  return tables;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

const tables = parseTables(schema);

for (const [tableName, requiredColumns] of Object.entries(requiredTables)) {
  assert(tables.has(tableName), `schema missing table: ${tableName}`);
  const columns = tables.get(tableName);
  for (const column of requiredColumns) {
    assert(columns.has(column), `table ${tableName} missing column: ${column}`);
  }
}

for (const indexName of requiredIndexes) {
  assert(schema.includes(`CREATE INDEX IF NOT EXISTS ${indexName}`), `schema missing index: ${indexName}`);
}

assert(schema.includes('PRAGMA foreign_keys = ON;'), 'schema should enable SQLite foreign keys');
assert(schema.includes('REFERENCES languages(id)'), 'schema should link language-owned tables to languages');
assert(schema.includes('REFERENCES users(id)'), 'schema should link learner-owned tables to users');

console.log(`schema ok - ${tables.size} tables validated`);
