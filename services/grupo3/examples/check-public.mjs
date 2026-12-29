// Opt-in V-02 check. Only the six fixed public DOIs leave the computer.
import assert from 'node:assert/strict';
import { checkReferences } from '../dist/veritas/references.js';
import { editorials, publications } from './interactive/sample.js';

const works = [...publications.map((item) => item.doi), ...editorials];
const expected = new Set([...works, ...publications.map((item) => item.notice)]);
const records = new Map();
for (const doi of expected) {
  const response = await fetch('https://api.crossref.org/works/' + doi, {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  assert.ok(response.ok, 'Crossref returned ' + response.status + ' for ' + doi);
  const { message } = await response.json();
  assert.equal(message.DOI.toLowerCase(), doi);
  records.set(doi, message);
}

for (const paper of publications) {
  const article = records.get(paper.doi);
  const notice = records.get(paper.notice);
  assert.ok(article['updated-by'].some((n) => n.DOI === paper.notice && n.type === paper.type));
  assert.ok(notice['update-to'].some((n) => n.DOI === paper.doi && n.type === paper.type));
  assert.equal(article.title[0], paper.title);
  assert.equal(article.page, paper.page);
  assert.equal(article.issue, paper.issue);
  assert.deepEqual(
    article.author.map(({ given, family }) => ({ given, family })),
    paper.authors,
  );
  console.log(paper.doi, paper.type, paper.notice);
}

// Replay the public records through the service without depending on search ranking.
const refs = publications.map(({ doi }) => ({ citation: doi, doi }));
refs.push({ citation: 'Editorial (2021)', title: 'Editorial', year: 2021 });
const result = await checkReferences(refs, async (url) => {
  assert.equal(url.origin, 'https://api.crossref.org');
  if (url.pathname === '/works') {
    assert.equal(url.searchParams.get('query.bibliographic'), 'Editorial');
    const items = editorials.map((doi) => records.get(doi));
    return Response.json({ message: { 'total-results': items.length, items } });
  }
  return Response.json({ message: records.get(url.pathname.slice('/works/'.length)) });
});
assert.deepEqual(
  result.findings.map((f) => [f.match, f.notice]),
  [
    ['matched', 'corrected'],
    ['matched', 'retracted'],
    ['ambiguous', 'unknown'],
  ],
);
console.log('Verified two notice links and two distinct editorials with the same title and year.');
