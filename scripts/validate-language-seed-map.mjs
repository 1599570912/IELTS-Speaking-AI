import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const shouldWriteArtifacts = args.includes('--write');

const seedPath = path.join(root, 'data/language-learning/seed-content-v1.json');
const schemaPath = path.join(root, 'data/language-learning/schema-v1.sql');
const seedSqlPath = path.join(root, 'data/language-learning/seed-content-v1.sql');
const staticApiContentPath = path.join(root, 'data/language-learning/static-api-content-v1.json');

const seed = JSON.parse(await readFile(seedPath, 'utf8'));
const schema = await readFile(schemaPath, 'utf8');

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function toJson(value, fallback = []) {
  return JSON.stringify(value ?? fallback);
}

function parseTables(source) {
  const tables = new Map();
  const createTablePattern = /CREATE TABLE IF NOT EXISTS\s+([a-z_]+)\s*\(([\s\S]*?)\);/gi;
  let match;

  while ((match = createTablePattern.exec(source))) {
    const [, tableName, body] = match;
    const columns = new Map();

    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim().replace(/,$/, '');
      if (!line || /^(PRIMARY|FOREIGN|UNIQUE|CHECK)\b/i.test(line)) {
        continue;
      }

      const [name] = line.split(/\s+/);
      columns.set(name, {
        definition: line,
        hasDefault: /\bDEFAULT\b/i.test(line),
        notNull: /\bNOT NULL\b/i.test(line),
        primaryKey: /\bPRIMARY KEY\b/i.test(line),
        references: line.match(/\bREFERENCES\s+([a-z_]+)\(id\)/i)?.[1] || null
      });
    }

    tables.set(tableName, columns);
  }

  return tables;
}

function withOrder(items, mapper) {
  return items.map((item, index) => ({ ...mapper(item, index), sort_order: index + 1 }));
}

function expectedOutput(value) {
  return typeof value === 'string' ? value : toJson(value, '');
}

const mappings = [
  {
    collection: 'languages',
    table: 'languages',
    rows: seed.languages.map((item) => ({
      id: item.id,
      name: item.name,
      native_name: item.native_name,
      level_system: item.level_system,
      supported_skills_json: toJson(item.supported_skills),
      language_specific_dimensions_json: toJson(item.language_specific_dimensions)
    }))
  },
  {
    collection: 'domains',
    table: 'domains',
    rows: withOrder(seed.domains, (item) => ({
      id: item.id,
      language_id: item.language,
      title: item.title,
      description: item.description || '',
      target_levels_json: toJson(item.target_levels)
    }))
  },
  {
    collection: 'scenarios',
    table: 'scenarios',
    rows: seed.scenarios.map((item) => ({
      id: item.id,
      language_id: item.language,
      domain_id: item.domain_id,
      title: item.title,
      setting: item.setting || '',
      learner_role: item.learner_role || '',
      counterpart_role: item.counterpart_role || '',
      target_levels_json: toJson(item.target_levels),
      communication_goals_json: toJson(item.communication_goals),
      scenario_tags_json: toJson(item.scenario_tags)
    }))
  },
  {
    collection: 'tasks',
    table: 'tasks',
    rows: withOrder(seed.tasks, (item) => ({
      id: item.id,
      scenario_id: item.scenario_id,
      title: item.title,
      goal: item.goal,
      success_criteria_json: toJson(item.success_criteria),
      input_mode: item.input_mode,
      output_mode: item.output_mode,
      estimated_minutes: item.estimated_minutes,
      focus_skill: item.focus_skill,
      reuse_targets_json: toJson(item.reuse_targets)
    }))
  },
  {
    collection: 'dialogues',
    table: 'dialogues',
    rows: seed.dialogues.map((item) => ({
      id: item.id,
      task_id: item.task_id,
      style: item.style,
      speed: item.speed,
      translation: item.translation || '',
      notes: item.notes || ''
    }))
  },
  {
    collection: 'dialogues.lines',
    table: 'dialogue_lines',
    rows: seed.dialogues.flatMap((dialogue) =>
      withOrder(dialogue.lines || [], (line, index) => ({
        id: line.id || `${dialogue.id}_line_${String(index + 1).padStart(2, '0')}`,
        dialogue_id: dialogue.id,
        speaker: line.speaker,
        text: line.text,
        translation: line.translation || '',
        audio_ref: line.audio_ref ?? null,
        expression_refs_json: toJson(line.expression_refs),
        grammar_refs_json: toJson(line.grammar_refs),
        vocabulary_refs_json: toJson(line.vocabulary_refs),
        pronunciation_refs_json: toJson(line.pronunciation_refs)
      }))
    )
  },
  {
    collection: 'expressions',
    table: 'expressions',
    rows: seed.expressions.map((item) => ({
      id: item.id,
      language_id: item.language,
      text: item.text,
      translation: item.translation,
      function: item.function,
      formality: item.formality,
      level: item.level,
      slots_json: toJson(item.slots),
      example_variations_json: toJson(item.example_variations),
      naturalness_notes: item.naturalness_notes || '',
      review_priority: item.review_priority || 'medium'
    }))
  },
  {
    collection: 'grammar_points',
    table: 'grammar_points',
    rows: seed.grammar_points.map((item) => ({
      id: item.id,
      language_id: item.language,
      title: item.title,
      level: item.level,
      form: item.form,
      meaning: item.meaning,
      usage: item.usage,
      common_errors_json: toJson(item.common_errors),
      linked_expressions_json: toJson(item.linked_expressions),
      linked_scenarios_json: toJson(item.linked_scenarios)
    }))
  },
  {
    collection: 'vocabulary_items',
    table: 'vocabulary_items',
    rows: seed.vocabulary_items.map((item) => ({
      id: item.id,
      language_id: item.language,
      lemma: item.lemma,
      surface_forms_json: toJson(item.surface_forms),
      reading: item.reading ?? null,
      part_of_speech: item.part_of_speech,
      meaning: item.meaning,
      level: item.level,
      collocations_json: toJson(item.collocations),
      scenario_refs_json: toJson(item.scenario_refs),
      example_sentences_json: toJson(item.example_sentences)
    }))
  },
  {
    collection: 'pronunciation_points',
    table: 'pronunciation_points',
    rows: seed.pronunciation_points.map((item) => ({
      id: item.id,
      language_id: item.language,
      title: item.title,
      description: item.description,
      level: item.level,
      examples_json: toJson(item.examples),
      diagnostic_signal: item.diagnostic_signal || '',
      feedback_template: item.feedback_template || ''
    }))
  },
  {
    collection: 'practice_activities',
    table: 'practice_activities',
    rows: withOrder(seed.practice_activities, (item) => ({
      id: item.id,
      task_id: item.task_id,
      type: item.type,
      prompt: item.prompt,
      input_refs_json: toJson(item.input_refs),
      expected_output: expectedOutput(item.expected_output),
      evaluation_rubric_json: toJson(item.evaluation_rubric)
    }))
  },
  {
    collection: 're_encounter_links',
    table: 're_encounter_links',
    rows: seed.re_encounter_links.map((item) => ({
      id: item.id,
      expression_id: item.expression_id,
      source_scenario_id: item.source_scenario_id,
      future_scenario_ids_json: toJson(item.future_scenario_ids),
      note: item.note || ''
    }))
  }
];

const mappedTopLevelCollections = new Set(
  mappings
    .map((mapping) => mapping.collection)
    .filter((collection) => !collection.includes('.'))
);

for (const [key, value] of Object.entries(seed)) {
  if (Array.isArray(value)) {
    assert(mappedTopLevelCollections.has(key), `seed collection is not mapped to schema: ${key}`);
  }
}

const tables = parseTables(schema);
const idSets = new Map();

for (const mapping of mappings) {
  const table = tables.get(mapping.table);
  assert(table, `schema missing mapped table: ${mapping.table}`);
  assert(mapping.rows.length > 0, `mapping ${mapping.collection} produced no rows`);

  const ids = new Set();
  for (const row of mapping.rows) {
    assert(row.id, `${mapping.table} row is missing id`);
    assert(!ids.has(row.id), `${mapping.table} has duplicate mapped id: ${row.id}`);
    ids.add(row.id);
  }

  idSets.set(mapping.table, ids);
}

for (const mapping of mappings) {
  const table = tables.get(mapping.table);

  for (const row of mapping.rows) {
    for (const [columnName, column] of table.entries()) {
      const isRequired = column.primaryKey || (column.notNull && !column.hasDefault);
      if (isRequired) {
        assert(Object.hasOwn(row, columnName), `${mapping.table}.${row.id} missing required column: ${columnName}`);
      }
    }

    for (const [columnName, value] of Object.entries(row)) {
      const column = table.get(columnName);
      assert(column, `${mapping.table}.${row.id} maps unknown schema column: ${columnName}`);
      assert(value !== undefined, `${mapping.table}.${row.id} has undefined value for ${columnName}`);
      assert(value !== null || !column.notNull, `${mapping.table}.${row.id} has null value for NOT NULL column ${columnName}`);

      if (columnName.endsWith('_json')) {
        assert(typeof value === 'string', `${mapping.table}.${row.id} ${columnName} should be a JSON string`);
        JSON.parse(value);
      }

      if (column.references && value !== null) {
        const referencedIds = idSets.get(column.references);
        assert(referencedIds, `${mapping.table}.${columnName} references unmapped table: ${column.references}`);
        assert(referencedIds.has(value), `${mapping.table}.${row.id} references missing ${column.references} id: ${value}`);
      }
    }
  }
}

const tableRows = Object.fromEntries(mappings.map((mapping) => [mapping.table, mapping.rows]));
const allInputRefs = new Set([
  ...tableRows.dialogues.map((row) => row.id),
  ...tableRows.expressions.map((row) => row.id),
  ...tableRows.grammar_points.map((row) => row.id),
  ...tableRows.vocabulary_items.map((row) => row.id),
  ...tableRows.pronunciation_points.map((row) => row.id)
]);

for (const task of tableRows.tasks) {
  for (const expressionId of JSON.parse(task.reuse_targets_json)) {
    assert(idSets.get('expressions').has(expressionId), `task ${task.id} reuse target is missing expression: ${expressionId}`);
  }
}

for (const line of tableRows.dialogue_lines) {
  for (const expressionId of JSON.parse(line.expression_refs_json)) {
    assert(idSets.get('expressions').has(expressionId), `dialogue line ${line.id} references missing expression: ${expressionId}`);
  }
  for (const grammarId of JSON.parse(line.grammar_refs_json)) {
    assert(idSets.get('grammar_points').has(grammarId), `dialogue line ${line.id} references missing grammar point: ${grammarId}`);
  }
  for (const vocabularyId of JSON.parse(line.vocabulary_refs_json)) {
    assert(idSets.get('vocabulary_items').has(vocabularyId), `dialogue line ${line.id} references missing vocabulary item: ${vocabularyId}`);
  }
  for (const pronunciationId of JSON.parse(line.pronunciation_refs_json)) {
    assert(idSets.get('pronunciation_points').has(pronunciationId), `dialogue line ${line.id} references missing pronunciation point: ${pronunciationId}`);
  }
}

for (const grammar of tableRows.grammar_points) {
  for (const expressionId of JSON.parse(grammar.linked_expressions_json)) {
    assert(idSets.get('expressions').has(expressionId), `grammar ${grammar.id} references missing expression: ${expressionId}`);
  }
  for (const scenarioId of JSON.parse(grammar.linked_scenarios_json)) {
    assert(idSets.get('scenarios').has(scenarioId), `grammar ${grammar.id} references missing scenario: ${scenarioId}`);
  }
}

for (const vocabulary of tableRows.vocabulary_items) {
  for (const scenarioId of JSON.parse(vocabulary.scenario_refs_json)) {
    assert(idSets.get('scenarios').has(scenarioId), `vocabulary ${vocabulary.id} references missing scenario: ${scenarioId}`);
  }
}

for (const activity of tableRows.practice_activities) {
  for (const inputRef of JSON.parse(activity.input_refs_json)) {
    assert(allInputRefs.has(inputRef), `practice activity ${activity.id} references missing input: ${inputRef}`);
  }
}

for (const link of tableRows.re_encounter_links) {
  for (const scenarioId of JSON.parse(link.future_scenario_ids_json)) {
    assert(idSets.get('scenarios').has(scenarioId), `re-encounter link ${link.id} references missing future scenario: ${scenarioId}`);
  }
}

const rowCount = mappings.reduce((total, mapping) => total + mapping.rows.length, 0);
const collectionCount = mappedTopLevelCollections.size;
const tableCount = new Set(mappings.map((mapping) => mapping.table)).size;

if (shouldWriteArtifacts) {
  await writeArtifacts({ mappings, rowCount });
}

console.log(`seed map ok - ${collectionCount} collections mapped into ${tableCount} tables (${rowCount} rows validated)`);

async function writeArtifacts({ mappings, rowCount }) {
  await mkdir(path.dirname(seedSqlPath), { recursive: true });
  const sql = [
    '-- Generated by scripts/validate-language-seed-map.mjs --write',
    `-- Source: ${path.relative(root, seedPath)}`,
    `-- Rows: ${rowCount}`,
    'BEGIN TRANSACTION;',
    ...mappings.flatMap((mapping) => mapping.rows.map((row) => insertStatement(mapping.table, row))),
    'COMMIT;',
    ''
  ].join('\n');

  const staticApiContent = {
    version: 'seed-api-content-v1',
    source_version: seed.version || 'unknown',
    source_file: 'data/language-learning/seed-content-v1.json',
    generated_by: 'scripts/validate-language-seed-map.mjs --write',
    tables: Object.fromEntries(mappings.map((mapping) => [mapping.table, mapping.rows]))
  };

  await writeFile(seedSqlPath, sql, 'utf8');
  await writeFile(staticApiContentPath, `${JSON.stringify(staticApiContent, null, 2)}\n`, 'utf8');
  console.log(`wrote ${path.relative(root, seedSqlPath)}`);
  console.log(`wrote ${path.relative(root, staticApiContentPath)}`);
}

function insertStatement(table, row) {
  const columns = Object.keys(row);
  const values = columns.map((column) => sqlLiteral(row[column]));
  return `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${values.join(', ')});`;
}

function sqlLiteral(value) {
  if (value === null) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}
