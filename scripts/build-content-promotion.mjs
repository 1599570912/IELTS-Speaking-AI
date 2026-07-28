import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const language = valueAfter('--language') || 'en';
const level = valueAfter('--level') || 'A1';
const shouldWrite = args.includes('--write');

function valueAfter(flag) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : null;
}

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
}

function normalized(value) {
  return String(value || '').toLowerCase().replace(/[…{}?.,!'’-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function scoreVocabulary(item, scenario) {
  const lemma = normalized(item.lemma);
  const terms = scenario.vocabulary_terms.map(normalized);
  const exactIndex = terms.indexOf(lemma);
  let score = exactIndex >= 0 ? 200 - exactIndex : 0;
  const reasons = exactIndex >= 0 ? ['scenario_term'] : [];
  if ((item.scenario_refs || []).includes(scenario.scenario_id)) {
    score += 120;
    reasons.push('existing_scenario_reference');
  }
  if (item.frequency_rank) {
    score += Math.max(0, 30 - Math.floor(item.frequency_rank / 100));
    reasons.push('frequency_rank');
  }
  return { score, reasons };
}

function scoreExpression(item, scenario) {
  const text = normalized(item.text);
  let score = 0;
  const reasons = [];
  const functionIndex = scenario.expression_functions.indexOf(item.function);
  if (functionIndex >= 0) {
    score += 100 - functionIndex * 5;
    reasons.push('communication_function');
  }
  const markerIndex = scenario.expression_markers.findIndex((marker) => text.includes(normalized(marker)));
  if (markerIndex >= 0) {
    score += 150 - markerIndex * 5;
    reasons.push('scenario_marker');
  }
  score += Math.min(40, Math.floor(Math.log2((item.corpus_count || 1) + 1) * 5));
  return { score, reasons };
}

function rank(items, scenario, scorer, limit, mapper) {
  return items
    .map((item) => ({ item, ...scorer(item, scenario) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id))
    .slice(0, limit)
    .map((entry) => ({
      candidate_id: entry.item.id,
      score: entry.score,
      reasons: entry.reasons,
      decision: 'pending',
      ...mapper(entry.item)
    }));
}

const [rules, lexiconAsset, expressionAsset, seed] = await Promise.all([
  readJson('data/language-learning/promotion/scenario-rules-v1.json'),
  readJson('data/language-learning/corpus/graded-lexicon-v1.json'),
  readJson('data/language-learning/corpus/expression-candidates-v1.json'),
  readJson('data/language-learning/seed-content-v1.json')
]);

if (rules.language !== language || rules.level !== level) {
  throw new Error(`No scenario rules for ${language} ${level}`);
}

const existingLemmas = new Set(seed.vocabulary_items
  .filter((item) => item.language === language)
  .map((item) => normalized(item.lemma)));
const existingExpressionTexts = new Set(seed.expressions
  .filter((item) => item.language === language)
  .map((item) => normalized(item.text)));
const vocabulary = lexiconAsset.items.filter((item) => item.language === language && item.level === level);
const expressions = expressionAsset.items.filter((item) => item.language === language && item.level === level);

const queue = {
  version: 'content-promotion-queue-v1',
  generated_at: new Date().toISOString(),
  language,
  level,
  source_versions: {
    lexicon: lexiconAsset.version,
    expressions: expressionAsset.version,
    seed: seed.version
  },
  scenarios: rules.scenarios.map((scenario) => ({
    scenario_id: scenario.scenario_id,
    vocabulary: rank(
      vocabulary,
      scenario,
      scoreVocabulary,
      rules.candidate_limits.vocabulary,
      (item) => ({
        lemma: item.lemma,
        part_of_speech: item.part_of_speech,
        source_refs: item.source_refs,
        decision: existingLemmas.has(normalized(item.lemma)) ? 'already_curated' : 'pending'
      })
    ),
    expressions: rank(
      expressions,
      scenario,
      scoreExpression,
      rules.candidate_limits.expressions,
      (item) => ({
        text: item.text,
        function: item.function,
        corpus_count: item.corpus_count,
        attribution: item.attribution,
        decision: existingExpressionTexts.has(normalized(item.text)) ? 'already_curated' : 'pending'
      })
    )
  }))
};

const outputPath = path.join(root, `data/language-learning/promotion/${language}-${level.toLowerCase()}-candidate-queue-v1.json`);
if (shouldWrite) {
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(queue, null, 2)}\n`);
}

const totals = queue.scenarios.reduce((sum, scenario) => ({
  vocabulary: sum.vocabulary + scenario.vocabulary.length,
  expressions: sum.expressions + scenario.expressions.length
}), { vocabulary: 0, expressions: 0 });
console.log(`promotion queue ${shouldWrite ? 'written' : 'built'} - ${queue.scenarios.length} scenarios, ${totals.vocabulary} vocabulary suggestions, ${totals.expressions} expression suggestions`);
