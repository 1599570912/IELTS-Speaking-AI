import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const corpusDir = path.join(root, 'data/language-learning/corpus');

const [manifest, lexiconAsset, expressionAsset, report, seed] = await Promise.all([
  readJson('source-manifest-v1.json'),
  readJson('graded-lexicon-v1.json'),
  readJson('expression-candidates-v1.json'),
  readJson('coverage-report-v1.json'),
  readFile(path.join(root, 'data/language-learning/seed-content-v1.json'), 'utf8').then(JSON.parse)
]);

function readJson(name) {
  return readFile(path.join(corpusDir, name), 'utf8').then(JSON.parse);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function countBy(items, field) {
  return items.reduce((counts, item) => {
    counts[item[field]] = (counts[item[field]] || 0) + 1;
    return counts;
  }, {});
}

const sourceIds = new Set(manifest.sources.map((source) => source.id));
assert(manifest.version === 'language-corpus-v1', 'Unexpected corpus manifest version');
assert(sourceIds.size === 5, 'Expected four external sources plus the curated project seed');

for (const source of manifest.sources) {
  assert(source.license, `Missing licence for ${source.id}`);
  assert(source.attribution, `Missing attribution for ${source.id}`);
  assert(/^[a-f0-9]{64}$/.test(source.artifact_sha256), `Invalid artifact hash for ${source.id}`);
  assert(source.artifact_size_bytes > 0, `Empty artifact metadata for ${source.id}`);
}

const lexicon = lexiconAsset.items;
const expressions = expressionAsset.items;
const lexiconIds = new Set(lexicon.map((item) => item.id));
const expressionIds = new Set(expressions.map((item) => item.id));
assert(lexiconIds.size === lexicon.length, 'Lexicon IDs must be unique');
assert(expressionIds.size === expressions.length, 'Expression IDs must be unique');

const lexicalLevels = countBy(lexicon, 'level');
assert((lexicalLevels.A1 || 0) >= 1100, 'English A1 lexicon is below the source coverage floor');
assert((lexicalLevels.A2 || 0) >= 1300, 'English A2 lexicon is below the source coverage floor');
assert((lexicalLevels.N5 || 0) >= 700, 'Japanese N5 candidate lexicon is below the target floor');
assert((lexicalLevels.N4 || 0) >= 1000, 'Japanese N4 candidate lexicon is below the target floor');

for (const item of lexicon) {
  assert(item.lemma, `Lexicon item ${item.id} has no lemma`);
  assert(item.level_confidence > 0 && item.level_confidence <= 1, `Invalid confidence for ${item.id}`);
  assert(item.source_refs.every((sourceId) => sourceIds.has(sourceId)), `Unknown source on ${item.id}`);
  if (item.language === 'ja') {
    assert(item.level_status !== 'source_assigned', `Japanese level must not be presented as official on ${item.id}`);
    assert(
      item.level_basis.includes('not an official JLPT list')
        || ['project_seed_anchor', 'project_curated'].includes(item.level_status),
      `Japanese level caveat missing on ${item.id}`
    );
  }
}

const expressionLevels = countBy(expressions, 'level');
assert((expressionLevels.A1 || 0) >= 50, 'English A1 expression candidates are below target');
assert((expressionLevels.A2 || 0) >= 50, 'English A2 expression candidates are below target');
assert((expressionLevels.N5 || 0) >= 50, 'Japanese N5 expression candidates are below target');
assert((expressionLevels.N4 || 0) >= 20, 'Japanese N4 expression candidates are below target');

for (const item of expressions) {
  assert(item.review_status === 'candidate', `Expression ${item.id} bypasses review status`);
  assert(item.corpus_count >= 8, `Expression ${item.id} lacks corpus support`);
  assert(item.attribution.includes('tatoeba.org'), `Expression ${item.id} lacks Tatoeba attribution`);
  assert(item.source_sentence_ids.length >= 1, `Expression ${item.id} lacks source sentence IDs`);
  assert(item.source_refs.every((sourceId) => sourceIds.has(sourceId)), `Unknown expression source on ${item.id}`);
}

assert(report.lexicon_total === lexicon.length, 'Coverage report lexicon total is stale');
assert(report.expression_total === expressions.length, 'Coverage report expression total is stale');
assert(report.parallel_sentence_pairs_processed >= 100000, 'Aligned corpus coverage is unexpectedly small');
assert(report.project_seed_vocabulary.matched / report.project_seed_vocabulary.total >= 0.8, 'Too few curated seed vocabulary anchors matched');
assert(report.project_seed_vocabulary.total === seed.vocabulary_items.length, 'Corpus coverage report is stale against the current seed');
assert(report.project_seed_vocabulary.matched === seed.vocabulary_items.length, 'Current seed vocabulary is not fully covered by the corpus catalog');
assert(report.warnings.some((warning) => warning.includes('not official JLPT')), 'Coverage report must disclose Japanese level estimation');

console.log(
  `language corpus ok - ${lexicon.length} lexical items (${JSON.stringify(lexicalLevels)}), `
  + `${expressions.length} expression candidates (${JSON.stringify(expressionLevels)}), `
  + `${report.parallel_sentence_pairs_processed} aligned sentences checked`
);
