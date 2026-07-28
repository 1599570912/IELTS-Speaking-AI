import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const shouldWrite = args.includes('--write');
const reviewRelativePath = valueAfter('--review') || 'data/language-learning/promotion/en-a1-reviewed-v1.json';
const seedPath = path.join(root, 'data/language-learning/seed-content-v1.json');

function valueAfter(flag) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : null;
}

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function normalized(value) {
  return String(value || '').toLowerCase().replace(/[…{}?.,!'’-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function assertUnique(items, field, label) {
  const values = items.map((item) => item[field]);
  assert(new Set(values).size === values.length, `Duplicate ${label} ${field}`);
}

function upsertById(target, additions) {
  const additionsById = new Map(additions.map((item) => [item.id, item]));
  const merged = target.map((item) => additionsById.get(item.id) || item);
  const existingIds = new Set(target.map((item) => item.id));
  merged.push(...additions.filter((item) => !existingIds.has(item.id)));
  return merged;
}

function materializeReview(review, lexiconAsset) {
  const lexicalCandidates = new Map(lexiconAsset.items.map((item) => [item.id, item]));
  return {
    ...review,
    approved_vocabulary: review.approved_vocabulary.map((item) => {
      if (!item.source_candidate_id) return item;
      const candidate = lexicalCandidates.get(item.source_candidate_id);
      assert(candidate, `Missing lexical candidate ${item.source_candidate_id}`);
      return {
        id: item.id,
        language: candidate.language,
        lemma: item.lemma || candidate.lemma,
        surface_forms: item.surface_forms || candidate.surface_forms,
        reading: item.reading ?? candidate.reading,
        part_of_speech: item.part_of_speech || candidate.part_of_speech,
        meaning: item.meaning,
        level: candidate.level,
        scenario_refs: item.scenario_refs,
        source_candidate_id: item.source_candidate_id,
        source_refs: candidate.source_refs,
        level_basis: candidate.level_basis,
        level_confidence: candidate.level_confidence,
        review_status: item.review_status
      };
    })
  };
}

function validateReview(review, queue, seed, lexiconAsset, expressionAsset, manifest) {
  assert(review.version === 'content-promotion-review-v1', 'Unexpected review contract version');
  assert(review.status === 'approved', 'Review batch is not approved');
  assert(review.language === 'en' && review.level === 'A1', 'This batch must be English A1');
  assert(review.reviewed_by && review.reviewed_at, 'Review provenance is incomplete');
  assert(review.scenario_targets.length === 5, 'English A1 review must cover five current scenarios');

  const scenarioIds = new Set(seed.scenarios.map((scenario) => scenario.id));
  const targetScenarioIds = new Set(review.scenario_targets.map((target) => target.scenario_id));
  const sourceIds = new Set(manifest.sources.map((source) => source.id));
  const lexicalCandidates = new Map(lexiconAsset.items.map((item) => [item.id, item]));
  const expressionCandidates = new Map(expressionAsset.items.map((item) => [item.id, item]));
  const queuedCandidateIds = new Set(queue.scenarios.flatMap((scenario) => [
    ...scenario.vocabulary.map((item) => item.candidate_id),
    ...scenario.expressions.map((item) => item.candidate_id)
  ]));
  const existingVocabularyIds = new Set(seed.vocabulary_items.map((item) => item.id));
  const existingExpressionIds = new Set(seed.expressions.map((item) => item.id));

  assertUnique(review.approved_vocabulary, 'id', 'vocabulary');
  assertUnique(review.approved_vocabulary, 'lemma', 'vocabulary');
  assertUnique(review.approved_expressions, 'id', 'expression');
  assertUnique(review.re_encounter_links, 'id', 're-encounter link');
  assert(queue.version === 'content-promotion-queue-v1', 'Unexpected candidate queue version');
  assert(queue.language === review.language && queue.level === review.level, 'Candidate queue scope mismatch');
  assert(queue.scenarios.length === review.scenario_targets.length, 'Candidate queue scenario coverage mismatch');

  for (const target of review.scenario_targets) {
    assert(scenarioIds.has(target.scenario_id), `Unknown target scenario ${target.scenario_id}`);
    assert(target.minimum_vocabulary >= 15, `Vocabulary quality floor is too low for ${target.scenario_id}`);
    assert(target.minimum_expressions >= 8, `Expression quality floor is too low for ${target.scenario_id}`);
  }

  for (const item of review.approved_vocabulary) {
    assert(item.language === 'en' && item.level === 'A1', `Invalid vocabulary level on ${item.id}`);
    assert(item.lemma && item.meaning && item.part_of_speech, `Incomplete vocabulary ${item.id}`);
    assert(Array.isArray(item.surface_forms) && item.surface_forms.length >= 1, `Missing surface forms on ${item.id}`);
    assert(Array.isArray(item.scenario_refs) && item.scenario_refs.length >= 1, `Missing scenario refs on ${item.id}`);
    assert(item.scenario_refs.every((id) => targetScenarioIds.has(id)), `Out-of-scope scenario on ${item.id}`);
    assert(item.review_status === 'approved', `Vocabulary ${item.id} has not passed review`);
    assert(item.source_refs.every((id) => sourceIds.has(id)), `Unknown source on ${item.id}`);
    assert(!existingVocabularyIds.has(item.id) || seed.vocabulary_items.some((existing) => existing.id === item.id), `Vocabulary ID conflict ${item.id}`);
    if (item.source_candidate_id) {
      const candidate = lexicalCandidates.get(item.source_candidate_id);
      assert(candidate, `Missing lexical candidate ${item.source_candidate_id}`);
      assert(candidate.language === 'en' && candidate.level === 'A1', `Wrong candidate level for ${item.id}`);
      assert(normalized(candidate.lemma) === normalized(item.lemma), `Candidate lemma mismatch for ${item.id}`);
      assert(queuedCandidateIds.has(item.source_candidate_id), `Reviewed vocabulary ${item.id} was not in the candidate queue`);
    } else {
      assert(item.source_refs.includes('project_seed_v1'), `Project-curated vocabulary ${item.id} needs project source`);
    }
  }

  for (const item of review.approved_expressions) {
    assert(item.language === 'en' && item.level === 'A1', `Invalid expression level on ${item.id}`);
    assert(item.text && item.translation && item.function && item.formality, `Incomplete expression ${item.id}`);
    assert(Array.isArray(item.slots), `Missing slots on ${item.id}`);
    assert(item.example_variations.length >= 3, `Expression ${item.id} needs three examples`);
    assert(item.common_errors.length >= 1, `Expression ${item.id} needs a common error note`);
    assert(item.naturalness_notes, `Expression ${item.id} needs naturalness notes`);
    assert(item.review_status === 'approved', `Expression ${item.id} has not passed review`);
    assert(item.source_refs.every((id) => sourceIds.has(id)), `Unknown expression source on ${item.id}`);
    for (const candidateId of item.source_candidate_ids || []) {
      const candidate = expressionCandidates.get(candidateId);
      assert(candidate?.language === 'en' && candidate.level === 'A1', `Invalid expression candidate ${candidateId}`);
      assert(queuedCandidateIds.has(candidateId), `Reviewed expression ${item.id} was not in the candidate queue`);
    }
    assert(
      (item.source_candidate_ids || []).length > 0 || item.source_refs.includes('project_seed_v1'),
      `Expression ${item.id} needs candidate evidence or project curation provenance`
    );
    assert(!existingExpressionIds.has(item.id) || seed.expressions.some((existing) => existing.id === item.id), `Expression ID conflict ${item.id}`);
  }

  const promotedExpressionIds = new Set(review.approved_expressions.map((item) => item.id));
  const linkedExpressionIds = new Set(review.re_encounter_links.map((link) => link.expression_id));
  assert(
    [...promotedExpressionIds].every((id) => linkedExpressionIds.has(id)),
    'Every promoted expression must have a re-encounter link'
  );
  for (const link of review.re_encounter_links) {
    assert(promotedExpressionIds.has(link.expression_id) || existingExpressionIds.has(link.expression_id), `Unknown expression link ${link.id}`);
    assert(targetScenarioIds.has(link.source_scenario_id), `Invalid source scenario on ${link.id}`);
    assert(link.future_scenario_ids.length >= 1, `Re-encounter link ${link.id} has no future scenario`);
    assert(link.future_scenario_ids.every((id) => targetScenarioIds.has(id)), `Invalid future scenario on ${link.id}`);
  }
}

function scenarioCoverage(seed, review) {
  const expressionLevels = new Map(seed.expressions.map((item) => [item.id, item.level]));
  const coverage = Object.fromEntries(review.scenario_targets.map((target) => [target.scenario_id, {
    vocabulary: new Set(),
    expressions: new Set()
  }]));

  for (const item of seed.vocabulary_items) {
    if (item.language !== review.language || item.level !== review.level) continue;
    for (const scenarioId of item.scenario_refs || []) {
      coverage[scenarioId]?.vocabulary.add(item.id);
    }
  }
  for (const task of seed.tasks) {
    if (!coverage[task.scenario_id]) continue;
    for (const expressionId of task.reuse_targets || []) {
      if (expressionLevels.get(expressionId) === review.level) {
        coverage[task.scenario_id].expressions.add(expressionId);
      }
    }
  }
  for (const link of seed.re_encounter_links) {
    if (expressionLevels.get(link.expression_id) !== review.level) continue;
    coverage[link.source_scenario_id]?.expressions.add(link.expression_id);
    for (const scenarioId of link.future_scenario_ids || []) {
      coverage[scenarioId]?.expressions.add(link.expression_id);
    }
  }

  return Object.fromEntries(Object.entries(coverage).map(([scenarioId, value]) => [scenarioId, {
    vocabulary: value.vocabulary.size,
    expressions: value.expressions.size,
    vocabulary_ids: [...value.vocabulary].sort(),
    expression_ids: [...value.expressions].sort()
  }]));
}

const [rawReview, queue, seed, lexiconAsset, expressionAsset, manifest] = await Promise.all([
  readJson(reviewRelativePath),
  readJson('data/language-learning/promotion/en-a1-candidate-queue-v1.json'),
  readJson('data/language-learning/seed-content-v1.json'),
  readJson('data/language-learning/corpus/graded-lexicon-v1.json'),
  readJson('data/language-learning/corpus/expression-candidates-v1.json'),
  readJson('data/language-learning/corpus/source-manifest-v1.json')
]);

const review = materializeReview(rawReview, lexiconAsset);
validateReview(review, queue, seed, lexiconAsset, expressionAsset, manifest);
const promotedSeed = {
  ...seed,
  vocabulary_items: upsertById(seed.vocabulary_items, review.approved_vocabulary),
  expressions: upsertById(seed.expressions, review.approved_expressions),
  re_encounter_links: upsertById(seed.re_encounter_links, review.re_encounter_links)
};
const coverage = scenarioCoverage(promotedSeed, review);

for (const target of review.scenario_targets) {
  const actual = coverage[target.scenario_id];
  assert(actual.vocabulary >= target.minimum_vocabulary, `${target.scenario_id} has only ${actual.vocabulary} A1 vocabulary items`);
  assert(actual.expressions >= target.minimum_expressions, `${target.scenario_id} has only ${actual.expressions} A1 expressions`);
}

const report = {
  version: 'content-promotion-report-v1',
  reviewed_batch: review.batch_id,
  validated_at: new Date().toISOString(),
  write_applied: shouldWrite,
  approved_vocabulary: review.approved_vocabulary.length,
  approved_expressions: review.approved_expressions.length,
  approved_re_encounter_links: review.re_encounter_links.length,
  scenario_coverage: coverage
};

if (shouldWrite) {
  await writeFile(seedPath, `${JSON.stringify(promotedSeed, null, 2)}\n`);
  const reportPath = path.join(root, 'data/language-learning/promotion/en-a1-promotion-report-v1.json');
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
}

console.log(
  `content promotion ${shouldWrite ? 'applied' : 'validated'} - `
  + `${report.approved_vocabulary} vocabulary, ${report.approved_expressions} expressions, `
  + `${report.approved_re_encounter_links} re-encounter links; `
  + Object.entries(coverage).map(([id, value]) => `${id}:${value.vocabulary}v/${value.expressions}e`).join(', ')
);
