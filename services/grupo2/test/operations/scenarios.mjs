import { exerciseEvents } from './events.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Jobs } from '../../dist/operations/jobs.js';
import { PostgresStore } from '../../dist/operations/database.js';
import { WriteExecutor } from '../../dist/shared/write-executor.js';
import { fingerprint } from '../../dist/shared/fingerprint.js';
import { LocalConfirmations } from '../../dist/shared/confirmations.js';
import { enqueueManualRound } from '../../dist/boomerang/rounds/admission.js';
import { planRoundForJob } from '../../dist/boomerang/rounds/plan.js';
import { selectRound } from '../../dist/boomerang/rounds/selection.js';

export async function exercise(db) {
  const owner = 'fixture-' + randomUUID();
  const store = new PostgresStore(db);
  const grants = new LocalConfirmations();
  let now = new Date();
  const clock = () => new Date(now);
  const advance = ms => { now = new Date(+now + ms); };
  const worker = () => new Jobs(store, new WriteExecutor(store, grants, clock), clock);
  const a = worker();
  const audit = 'refcheck_iniciar_auditoria';
  const round = 'boomerang_iniciar_ronda';
  const del = 'boomerang_eliminar_datos';
  const call = operationId => ({
    operationId, requestId: randomUUID(), actor: {subject: owner}, idempotencyKey: randomUUID(),
    input: {path:{}, query:{}, body:{text:'PRIVATE-SYNTHETIC-DOC'}},
  });
  const query = (id, service='refcheck', subject=owner) => ({
    operationId: service+'_consultar_operacion', actor:{subject}, input:{path:{operationId:id}},
  });
  const grant = c => {
    c.confirmationId = randomUUID();
    grants.grant(c.confirmationId, {subject:owner, operationId:c.operationId,
      expiresAt:new Date(+now+60000), inputFingerprint:fingerprint(c.input)});
    return c;
  };
  const req = call(audit);
  const [first,duplicate] = await Promise.all([a.enqueue(req,2),worker().enqueue(req,2)]);
  assert.deepEqual(first,duplicate);
  assert.equal(first.statusUrl,'/api/v1/refcheck/operaciones/'+first.operationId);
  await assert.rejects(a.enqueue({...req,input:{body:{changed:true}}},2),/VERSION_OR_IDEMPOTENCY_CONFLICT/);
  const id=first.operationId;
  assert.equal((await a.read(query(id))).status,'queued');
  await assert.rejects(a.read(query(id,'boomerang')),/RESOURCE_NOT_FOUND/);
  await assert.rejects(a.read(query(id,'refcheck','someone-else')),/RESOURCE_NOT_FOUND/);
  let effects=0;
  const publish=async () => {effects++;return 'audit-1';};
  await a.runOne(audit, async lease=>{
    assert.equal(await a.renew(lease,1,2),true);
    advance(2000);
    assert.equal((await a.read(query(id))).progress.completed,1);
    assert.equal(await worker().claim(audit),null);
    advance(30000);
    const b=worker();
    assert.equal(await b.runOne(audit, async recovered=>{
      assert.equal(recovered.id,lease.id);
      assert.notEqual(recovered.token,lease.token);
      assert.equal(await a.renew(lease,2,2),false);
      return publish;
    }),true);
    return publish;
  });
  assert.equal(effects,1);
  const success=await worker().read(query(id));
  assert.deepEqual(success.progress,{completed:2,total:2,unit:'references'});
  assert.equal(success.resultRefs[0].kind,'audit');
  assert.equal(await a.claim(audit),null);
  const start=grant(call(round));
  const race=await Promise.allSettled([a.enqueue(start,4), worker().enqueue({...start,idempotencyKey:randomUUID()},4)]);
  assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
  const won=race.find(x=>x.status==='fulfilled').value;
  assert.match(race.find(x=>x.status==='rejected').reason.message,/ACCESS_DENIED/);
  await a.runOne(round,async ()=>async ()=>'round-1');
  advance(5000);
  assert.equal((await a.read(query(won.operationId,'boomerang'))).resultRefs[0].kind,'round');
  await exerciseRoundAdmission();

  async function exerciseRoundAdmission() {
    const manual = () => grant({ ...call(round), actor: {
      subject: owner, role: 'ADMIN', permissions: new Set(['boomerang:admin']),
    }, input: { path: {}, query: {}, body: { note: 'PRIVATE-SYNTHETIC-DOC' } } });
    const saved = [];
    const submit = c => enqueueManualRound(worker(), c, clock, async (_db, id, note) => {
      assert.equal(note, c.input.body.note);
      saved.push(id);
    });
    const first = manual();
    await assert.rejects(submit({ ...first, actor: { ...first.actor, role: 'USER' } }), /ACCESS_DENIED/);
    await assert.rejects(submit({ ...first, actor: { ...first.actor, permissions: new Set() } }), /ACCESS_DENIED/);
    await assert.rejects(submit({ ...first, confirmationId: undefined }), /ACCESS_DENIED/);
    const other = manual();
    const requests = [first, other];
    const results = await Promise.allSettled(requests.map(submit));
    const winner = results.findIndex(r => r.status === 'fulfilled');
    assert.notEqual(winner, -1);
    assert.match(results[1 - winner].reason.message, /STATE_CONFLICT/);
    const accepted = results[winner].value;
    assert.deepEqual(await submit(requests[winner]), accepted);
    assert.deepEqual(saved, [accepted.operationId]);
    await a.runOne(round, async lease => {
      assert.equal(lease.id, accepted.operationId);
      await assert.rejects(submit(requests[1 - winner]), /STATE_CONFLICT/);
      assert.equal(await a.renew(lease, 0, 0), true);
      return async () => 'manual-1';
    });
    assert.equal((await a.read(query(accepted.operationId, 'boomerang'))).status, 'succeeded');
    // A transaction rejected for concurrency must not consume the losing grant.
    const retry = await submit(requests[1 - winner]);
    assert.notEqual(retry.operationId, accepted.operationId);
    assert.equal(saved.length, 2);
    await a.runOne(round, async lease => {
      assert.equal(await a.renew(lease, 0, 0), true);
      return async () => 'manual-2';
    });
    assert.equal((await a.read(query(retry.operationId, 'boomerang'))).status, 'succeeded');

    for (const [code, status, retryable] of [
      ['PROCESSING_DEADLINE_EXCEEDED', 504, true], ['STATE_CONFLICT', 409, false],
    ]) {
      const operation = await submit(manual());
      await a.runOne(round, async lease => {
        if (code === 'STATE_CONFLICT') {
          await planRoundForJob([], {
            roster: new Map(), windows: new Map(), horizon: [0, 50000], responseDeadline: 10, marginMs: 1, now: 1,
          }, { now: () => 10, renew: () => a.renew(lease, 0, 0) });
        } else {
          let tick = 0;
          const members = ['a', 'b'].map(id => ({ id, weeks: ['w'], slots: [[10, 20]] }));
          selectRound([{ id: 'test', exchangeKey: 'one', quality: 1, members }], new Map(),
            { now: () => tick++, budgetMs: 1 });
        }
        return async () => 'unexpected';
      });
      const result = await a.read(query(operation.operationId, 'boomerang'));
      assert.equal(result.status, 'failed');
      assert.deepEqual(result.resultRefs, []);
      assert.deepEqual([result.error.code, result.error.status, result.error.retryable], [code, status, retryable]);
    }
  }
  const drop=grant(call(del));
  await assert.rejects(a.enqueue(drop,1,async ()=>{throw Error('rollback')}),/rollback/);
  const deletion=await a.enqueue(drop,1);
  await a.runOne(del,async ()=>async ()=>null);
  assert.deepEqual((await a.read(query(deletion.operationId,'boomerang'))).resultRefs,[]);
  const broken=await a.enqueue(call(audit),1);
  await a.runOne(audit,async ()=>async tx=>{
    await tx.$executeRaw`UPDATE grupo2.jobs SET completed=1 WHERE id=${broken.operationId}`;
    throw Error('PRIVATE-SYNTHETIC-DOC');
  });
  const failed=await a.read(query(broken.operationId));
  assert.equal(failed.status,'failed');
  assert.equal(failed.error.code,'INTERNAL_ERROR');
  assert.equal(failed.progress.completed,0);
  assert.deepEqual(failed.resultRefs,[]);
  const timeout=await a.enqueue(call(audit),null);
  advance(600000);
  await a.expire();
  assert.equal((await a.read(query(timeout.operationId))).error.code,'PROCESSING_DEADLINE_EXCEEDED');
  const dump=await store.run(tx=>tx.$queryRaw`SELECT row_to_json(j) FROM grupo2.jobs j WHERE owner=${owner}`);
  assert.equal(dump.length,9);
  assert.ok(!JSON.stringify(dump).includes('PRIVATE-SYNTHETIC-DOC'));
  await exerciseEvents(a,clock,advance,req.requestId,[id,broken.operationId,timeout.operationId]);
  assert.equal((await a.read(query(id))).status,'succeeded');
  advance(7*86400000);
  await assert.rejects(a.read(query(id)),/RESOURCE_NOT_FOUND/);
  await a.purge();
  const [{ remaining }] = await a.transaction(tx => tx.$queryRaw`SELECT count(*)::int AS remaining FROM grupo2.outbox`);
  assert.equal(remaining,0);
  return {success,failed,first};
}
