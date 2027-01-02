/**
 * Retrieval evaluation over eight courses of student notes.
 *
 *   npm run build && node eval/retrieval/run.mjs [--lexical] [--misses]
 *
 * Needs GEMINI_API_KEY unless --lexical. Embeddings are cached in .cache.json.
 * "test" courses are held out: never tune thresholds or ranking against them.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const dist = (path) => import(pathToFileURL(`${here}../../dist/syncnotes/${path}`).href);
const { parseMarkdownBlocks } = await dist('domain/markdown-parser.js');
const { evaluateExtractiveConsultation } = await dist('domain/consultation/consultation-evaluation.js');
const { GeminiEmbeddingsClient, GEMINI_EMBEDDING_MODEL } = await dist('infrastructure/gemini-embeddings.client.js');
const { SyncnotesSemanticSearchService, cosineSimilarity } = await dist('application/syncnotes-semantic-search.service.js');

const TEST_COURSES = ['ingenieria-de-software', 'sistemas-operativos'];
const TOP = 5;
const lexicalOnly = process.argv.includes('--lexical');
const showMisses = process.argv.includes('--misses');
const cachePath = `${here}.cache.json`;
const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

class CachedClient extends GeminiEmbeddingsClient {
  isConfigured() {
    return !lexicalOnly;
  }
  async embedBatch(texts, taskType) {
    const keys = texts.map((t) => createHash('sha1').update(`${GEMINI_EMBEDDING_MODEL}\n${taskType}\n${t}`).digest('hex'));
    const missing = keys.map((k, i) => (cache[k] ? -1 : i)).filter((i) => i >= 0);
    // One chunk per API key in parallel; a rate-limited chunk moves on to the next key.
    const apiKeys = (process.env.GEMINI_API_KEYS ?? process.env.GEMINI_API_KEY).split(',');
    const size = Math.min(45, Math.max(1, Math.ceil(missing.length / apiKeys.length)));
    const chunks = [];
    for (let i = 0; i < missing.length; i += size) chunks.push(missing.slice(i, i + size));
    await Promise.all(
      chunks.map(async (chunk, n) => {
        for (let attempt = 0; chunk.length > 0; attempt += 1) {
          try {
            // The client reads the variable synchronously, before its first await.
            process.env.GEMINI_API_KEY = apiKeys[(n + attempt) % apiKeys.length];
            const vectors = await super.embedBatch(chunk.map((i) => texts[i]), taskType);
            chunk.forEach((i, j) => (cache[keys[i]] = vectors[j].map((v) => +v.toFixed(6))));
            writeFileSync(cachePath, JSON.stringify(cache));
            return;
          } catch (error) {
            if (attempt >= 16) throw error;
            if ((attempt + 1) % apiKeys.length === 0) await sleep(35_000);
          }
        }
      }),
    );
    return keys.map((k) => cache[k]);
  }
}

const courses = readdirSync(`${here}corpus`).map((f) => f.replace(/\.md$/, ''));
const materials = courses.map((course) => {
  const parsed = parseMarkdownBlocks(readFileSync(`${here}corpus/${course}.md`, 'utf8'));
  const blocks = parsed.map((block, ordinal) => ({
    id: `${course}#${String(ordinal).padStart(4, '0')}`,
    versionId: course,
    materialId: course,
    ordinal,
    blockType: block.kind === 'code' ? 'CODE' : block.kind === 'formula' ? 'FORMULA' : 'TEXT',
    text: block.text,
    sourceLocator: {
      kind: block.kind,
      headingPath: block.headingPath,
    },
    createdAt: new Date(0),
  }));
  return {
    id: course,
    title: `${course}.md`,
    status: 'ACTIVE',
    ownerId: 'o',
    owner: { id: 'o', externalId: 'e', displayName: 'Estudiante' },
    sources: [{ id: course, sourceType: 'MARKDOWN', reference: course, label: null, metadata: {}, createdAt: new Date(0) }],
    versions: [{ id: course, versionNumber: 1, status: 'READY', blocks }],
    operations: [],
  };
});
const allBlocks = materials.flatMap((m) => m.versions[0].blocks);

const questions = readdirSync(`${here}questions`).flatMap((f) =>
  readFileSync(`${here}questions/${f}`, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)),
);

// Every gold snippet must identify exactly one block of its own course.
const broken = [];
for (const q of questions) {
  q.relevant = q.gold.map((snippet) => {
    const found = allBlocks.filter((b) => b.materialId === q.doc && b.text.includes(snippet));
    if (found.length !== 1) broken.push(`${q.id}: ${found.length} blocks for "${snippet}"`);
    return found[0]?.id;
  });
}
if (broken.length > 0) {
  console.error(`${broken.length} broken gold snippets\n${broken.join('\n')}`);
  process.exit(1);
}

const byId = new Map(allBlocks.map((b) => [b.id, b]));
// In-memory stand-in for pgvector; the cosine distance is the same.
const stored = new Map();
const repository = {
  updateContentBlockEmbeddings: async (updates) =>
    updates.forEach((u) => stored.set(u.id, u.embedding)),
  findContentBlockSimilarities: async (ids, query) =>
    new Map(
      ids.filter((id) => stored.has(id)).map((id) => [id, cosineSimilarity(query, stored.get(id))]),
    ),
};
const semantic = new SyncnotesSemanticSearchService(new CachedClient(), repository);

// Warm the query cache in batches to stay under the request limit.
const client = new CachedClient();
for (let i = 0; !lexicalOnly && i < questions.length; i += 100) {
  await client.embedBatch(questions.slice(i, i + 100).map((q) => q.question), 'RETRIEVAL_QUERY');
}

const rows = [];
for (const q of questions) {
  const semanticScores = lexicalOnly ? undefined : await semantic.computeSemanticScores(q.question, materials);
  if (!lexicalOnly && semanticScores.size !== allBlocks.length) {
    throw new Error(`semantic scores incomplete for ${q.id}: ${semanticScores.size}/${allBlocks.length}`);
  }
  const response = evaluateExtractiveConsultation({
    question: q.question,
    appliedFilters: {},
    materials,
    maxCitations: TOP,
    semanticScores,
  });
  const got = response.citations.map((c) => c.blockId);
  const rank = got.findIndex((id) => q.relevant.includes(id)) + 1;
  rows.push({
    ...q,
    split: TEST_COURSES.includes(q.doc) ? 'test' : 'dev',
    got,
    rank,
    covered: q.relevant.filter((id) => got.includes(id)).length,
  });
}

const pct = (n, d) => (d === 0 ? '-' : `${((100 * n) / d).toFixed(1)}%`);
function summary(label, set) {
  const answerable = set.filter((r) => r.gold.length > 0);
  const none = set.filter((r) => r.gold.length === 0);
  const golds = answerable.reduce((s, r) => s + r.gold.length, 0);
  return {
    grupo: label,
    n: set.length,
    'primero': pct(answerable.filter((r) => r.rank === 1).length, answerable.length),
    'en 5': pct(answerable.reduce((s, r) => s + r.covered, 0), golds),
    MRR: answerable.length ? (answerable.reduce((s, r) => s + (r.rank ? 1 / r.rank : 0), 0) / answerable.length).toFixed(3) : '-',
    'citas por respuesta': answerable.length ? (answerable.reduce((s, r) => s + r.got.length, 0) / answerable.length).toFixed(1) : '-',
    'rechaza sin respuesta': pct(none.filter((r) => r.got.length === 0).length, none.length),
  };
}
console.log(`bloques ${allBlocks.length}, preguntas ${rows.length}, ${lexicalOnly ? 'solo palabras' : 'híbrido'}`);
const categories = [...new Set(rows.map((r) => r.category))];
console.table([
  ...categories.map((c) => summary(c, rows.filter((r) => r.category === c))),
  summary('DEV', rows.filter((r) => r.split === 'dev')),
  summary('TEST', rows.filter((r) => r.split === 'test')),
]);
if (showMisses) {
  for (const r of rows.filter((x) => x.split === 'dev' && x.gold.length > 0 && x.rank !== 1).slice(0, 40)) {
    console.log(`${r.category} | ${r.question}\n   quería: ${byId.get(r.relevant[0]).text.slice(0, 90)}\n   dio ${r.rank || 'no'}: ${r.got[0] ? byId.get(r.got[0]).text.slice(0, 90) : '(nada)'}`);
  }
}
