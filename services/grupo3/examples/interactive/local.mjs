import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../dist/app.module.js';
import { StudyPlanner } from '../../dist/chronostudy/planner.js';
import { Platform } from '../../dist/shared/access.js';
import { Database } from '../../dist/shared/database.js';
import { Documents, METADATA } from '../../dist/veritas/documents.js';
import { RefCheck } from '../../dist/veritas/refcheck.js';
import { Boomerang } from '../../dist/chronostudy/boomerang-reader.js';
import { auditExample, boomerang } from './examples-g2.mjs';
import { editorials, publications } from './sample.js';

// Offline fixtures. Unrecognized identifiers never fall through to an external provider.
async function catalogue(url) {
  const doi = url.pathname.replace(/^\/works\/(https:\/\/doi\.org\/)?/, '');
  const record = { type: 'journal-article', published: { 'date-parts': [[2024]] } };
  const paper = publications.find((entry) => entry.doi === doi);
  if (paper) {
    if (url.hostname === 'api.openalex.org') return Response.json({ doi, related_works: [] });
    return Response.json({
      message: {
        ...record,
        DOI: doi,
        title: [paper.title],
        author: paper.authors,
        'container-title': ['PLOS ONE'],
        volume: '19',
        issue: paper.issue,
        page: paper.page,
        'updated-by': [{ type: paper.type, DOI: paper.notice }],
      },
    });
  }
  if (doi === '10.5555/offline') return new Response(null, { status: 503 });
  const comparison = {
    id: 'https://openalex.org/W9876543210',
    doi: '10.5555/example-comparison',
    title: 'Repaso y memoria a largo plazo',
    publication_year: 2025,
    is_retracted: false,
  };
  if (url.pathname === '/works') {
    if (
      url.searchParams.get('query.bibliographic') === 'Editorial' &&
      url.searchParams.get('filter') === 'from-pub-date:2021-01-01,until-pub-date:2021-12-31'
    ) {
      const items = editorials.map((DOI) => ({
        DOI,
        title: ['Editorial'],
        published: { 'date-parts': [[2021]] },
      }));
      return Response.json({ message: { 'total-results': 38246, items } });
    }
    if (url.hostname === 'api.openalex.org' && url.searchParams.get('filter') === 'openalex:W9876543210')
      return Response.json({ results: [comparison] });
    const items =
      url.searchParams.get('query.bibliographic') === 'Redes'
        ? ['10.5555/a', '10.5555/b'].map((DOI) => ({ ...record, DOI, title: ['Redes'] }))
        : [];
    return Response.json({
      message: { 'total-results': items.length, items },
      meta: { count: 0 },
      results: [],
    });
  }
  if (!['10.5555/first', '10.5555/second'].includes(doi)) return new Response(null, { status: 404 });
  const first = doi === '10.5555/first';
  if (url.hostname === 'api.openalex.org')
    return Response.json({ doi, publication_year: 2024, related_works: first ? [comparison.id] : [] });
  return Response.json({
    message: {
      ...record,
      DOI: doi,
      title: [first ? 'Memoria' : 'Métodos'],
      author: [first ? { family: 'Díaz', given: 'Berta' } : { family: 'Pérez', given: 'Ana' }],
      'updated-by': [{ type: first ? 'correction' : 'retraction' }],
    },
  });
}

export function localDrafts() {
  const uploads = new Map();
  const jobs = new Map();
  function discard(job) {
    const upload = jobs.get(job);
    if (!upload) return;
    clearTimeout(upload.expiry);
    upload.bytes.fill(0);
    jobs.delete(job);
  }
  function current(job) {
    const upload = jobs.get(job);
    if (upload && Date.now() >= upload.expiresAt) return discard(job);
    return upload;
  }
  const refCheck = {
    forStudent(owner, stamp) {
      for (const [job, upload] of jobs) {
        if (upload.owner === owner && upload.audit?.stamp === stamp) return current(job)?.audit?.reader;
      }
    },
  };
  const documents = {
    enabled: true,
    async reserve(owner, id, job, until) {
      const upload = uploads.get(id);
      const now = Date.now();
      const expiresAt = Math.min(until.getTime(), now + 600_000);
      if (upload?.owner !== owner || jobs.has(job) || !(expiresAt > now)) return null;
      uploads.delete(id);
      const expiry = setTimeout(() => discard(job), expiresAt - now).unref();
      jobs.set(job, { ...upload, expiresAt, expiry });
      return upload.bytes.length;
    },
    async read(owner, job) {
      const upload = current(job);
      return upload?.owner === owner ? upload.bytes : null;
    },
    async release(owner, job) {
      if (jobs.get(job)?.owner === owner) discard(job);
    },
  };
  return { uploads, documents, refCheck };
}

export async function startApi(platform) {
  const url = process.env.DATABASE_URL;
  if (
    !/^postgresql:\/\/aura_demo@localhost:5432\/aura_g3_demo\?host=\/tmp\/aura-g3\.[a-zA-Z0-9]{8}&schema=grupo3$/.test(
      url,
    )
  ) {
    throw new Error('Use run.sh to start a disposable database.');
  }
  const db = new Database({ datasourceUrl: url });
  const { uploads, documents, refCheck } = localDrafts();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Platform)
    .useValue(platform)
    .overrideProvider(Database)
    .useValue(db)
    .overrideProvider(Documents)
    .useValue(documents)
    .overrideProvider(RefCheck)
    .useValue(refCheck)
    .overrideProvider(Boomerang)
    .useValue(boomerang)
    .overrideProvider(METADATA)
    .useValue(catalogue)
    .compile();
  const app = module.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();

  return { db, planner: app.get(StudyPlanner), uploads, origin, close: () => app.close() };
}

export async function openLocalServices() {
  const requests = new Map();
  const linked = new Set();
  const platform = {
    onRevocation() {
      return () => {};
    },
    async verify(token, audience) {
      const entry = requests.get(token);
      return entry?.audience === audience ? entry : null;
    },
    async confirmation(id) {
      return requests.get(id)?.approval ?? null;
    },
  };
  const { origin, uploads, db, planner, close } = await startApi(platform);

  // Mint credentials for exactly one internal HTTP call. Never trust headers from the page.
  async function call(ownerId, path, action) {
    const service = path.startsWith('veritas/') ? 'veritas' : 'chronostudy';
    const token = randomUUID();
    const expiresAt = Date.now() + 30_000;
    const headers = { authorization: token };
    const grant = { ownerId, expiresAt, audience: 'g3.' + service, scopes: [service + ':read'] };
    if (action) {
      const { operation, body, target = '', key } = action;
      grant.scopes = [operation.replace('_', ':')];
      const id = ownerId + ':' + key;
      Object.assign(headers, {
        'content-type': 'application/json',
        'idempotency-key': key,
        'x-confirmation-id': id,
      });
      grant.approval = { ownerId, operation, target, body, expiresAt };
      if (requests.has(id)) throw new Error('Write in progress');
      if (action.tutoringStamp) {
        grant.approval.tutoringStamp = action.tutoringStamp;
        grant.scopes.push('boomerang:read');
      }
      if (action.bytes) {
        const audit = action.reuse ? auditExample(ownerId, body.documentId, key, expiresAt) : null;
        if (audit) {
          grant.approval.refCheck = audit.selection;
          grant.scopes.push('refcheck:read');
        }
        uploads.set(body.documentId, { owner: ownerId, bytes: action.bytes, audit });
      }
      requests.set(id, grant);
    }
    requests.set(token, grant);
    try {
      const response = await fetch(origin + '/api/v1/' + path, {
        headers,
        method: action ? 'POST' : 'GET',
        body: JSON.stringify(action?.body),
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      });
      const body = await response.json();
      if (response.ok && (action?.tutoringStamp || action?.reuse)) {
        linked.add(body.data.operationId ?? body.data.planId);
      }
      return { status: response.status, body };
    } finally {
      requests.delete(token);
      requests.delete(headers['x-confirmation-id']);
      if (action?.bytes && uploads.delete(action.body.documentId)) action.bytes.fill(0);
    }
  }
  return { db, planner, call, linked, close };
}
