import test from 'node:test';
import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { a03,a04,now,other,specs,response,header,references,availability,exchanges } from './fixtures.mjs';
import { links,tutoring } from './projections.mjs';

const ajv=addFormats(new Ajv2020({strict:false}));
function validator(service,path) {
  const spec=specs[service];
  assert.equal(spec.info.version,'0.1.0');
  return ajv.compile({...response(service,path).schema,components:spec.components});
}
const auditSchema=validator('refcheck',header);
const operationSchema=validator('refcheck','/operaciones/{operationId}');
const pageSchema=validator('refcheck',references);
const slotsSchema=validator('boomerang',availability);
const listSchema=validator('boomerang',exchanges);
const valid=(check,data)=>assert.ok(check(data),ajv.errorsText(check.errors));

test('A-03: 50 + 1, counts, completeness and minimum authorized output',()=>{
  const f=a03();
  valid(operationSchema,f.operation);
  valid(auditSchema,f.audit);
  for(const p of f.pages) valid(pageSchema,p);
  assert.deepEqual(f.pages.map(p=>p.data.items.length),[50,1]);
  const rows=f.pages.flatMap(x=>x.data.items);
  for(const [status,total] of Object.entries(f.audit.data.summary.byStatus))assert.equal(rows.filter(x=>x.status===status).length,total);
  assert.equal(rows.filter(x=>x.needsManualReview).length,1);
  assert.equal(rows[2].matchProbability,0.97);
  assert.equal(rows[2].discrepancies[0].field,'year');
  assert.equal(f.audit.data.sourceCoverage[2].basis,'manual_load');
  assert.deepEqual(links(f),{auditId:'audit-example-01',version:1,links:[
    {referenceId:'ref-1',version:1,doi:'10.0000/unique',source:'crossref',retrievedAt:'2026-12-09T10:00:00-04:00'},
  ]});
});
test('A-03: a completion flag does not replace a current receipt for this audit',()=>{
  for (const change of [
    f=>{delete f.operation}, f=>{f.operation.data.status='processing'},
    f=>{f.operation.data.resultRefs[0].resourceId='another'}, f=>{f.grant.operationId='another'},
    f=>{f.grant.purpose='another'}, f=>{f.operation.meta.completeness='partial'},
  ]) {
    const f=a03();
    change(f);
    assert.throws(()=>links(f),/denied/);
  }
});
test('A-03: an expired or invalid timestamp on either snapshot or proof invalidates reuse',()=>{
  for (const key of ['operation','audit','again']) {
    for (const expiresAt of [new Date(now).toISOString(),undefined,'invalid']) {
      const f=a03();
      f[key].data.expiresAt=expiresAt;
      assert.throws(()=>links(f),/stale/);
    }
  }
});
test('A-03: changed version is structurally valid but unusable',()=>{
  const f=a03(); f.again.data.version++;
  valid(auditSchema,f.again);assert.throws(()=>links(f),/stale/);
});
test('A-03: repeated cursor, partial page, expired consent, wrong draft and unavailable source',()=>{
  for(const change of [
    f=>{f.pages[1].data.page.nextCursor='cursor-50'},f=>{f.pages[0].meta.completeness='partial'},
    f=>{f.grant.expiresAt=0},f=>{f.grant.document='other'},f=>{f.pages=null},f=>{f.grant.completed=false},
  ]){const f=a03();change(f);assert.throws(()=>links(f),/incomplete|denied|unavailable/)}
});
test('A-04: two status filters and only time intervals',()=>{
  const f=a04();
  valid(slotsSchema,f.slots);for(const list of f.lists)valid(listSchema,list);
  assert.deepEqual(tutoring(f),{windows:[{start:'2026-12-14T14:00:00-04:00',end:'2026-12-14T17:00:00-04:00'}],
    sessions:[{state:'confirmed',interval:{start:'2026-12-14T18:00:00.000Z',end:'2026-12-14T19:00:00.000Z'}},
      {state:'scheduled',interval:{start:'2026-12-15T14:00:00.000Z',end:'2026-12-15T15:00:00.000Z'}}]});
});
test('A-04: cancelled tutoring disappears on refresh, empty windows are not a failure',()=>{
  const f=a04();f.slots.data.windows=[];f.lists[0].data.items=[];
  valid(slotsSchema,f.slots);valid(listSchema,f.lists[0]);
  assert.deepEqual(tutoring(f).windows,[]);assert.deepEqual(tutoring(f).sessions.map(x=>x.state),['scheduled']);
  f.slots=null;assert.throws(()=>tutoring(f),/unavailable/);
});
test('A-04: the mandatory version is a response header on both lists, including empty pages',()=>{
  const contract=specs.boomerang.paths['/api/v1/boomerang/intercambios'].get.responses[200];
  const version=contract.headers['X-Occupancy-Version'];
  assert.equal(version.required,true);
  const check=ajv.compile(version.schema);
  const f=a04();
  for (const [i,list] of f.lists.entries()) {
    list.data.items=[];
    valid(listSchema,list);
    valid(check,new Headers(f.listHeaders[i]).get('x-occupancy-version'));
  }
  for (const value of ['', 'a'.repeat(63), 'F'.repeat(64), '0'.repeat(65)]) assert.equal(check(value),false);
  assert.deepEqual(tutoring(f).sessions,[]);
  f.listHeaders[1]={'x-occupancy-version':'b'.repeat(64)};
  assert.throws(()=>tutoring(f),/stale/);
  f.listHeaders[0]={'X-Occupancy-Version':'b'.repeat(64)};
  assert.deepEqual(tutoring(f).sessions,[]);
});
test('A-04: missing, malformed and duplicate versions invalidate even an empty page',()=>{
  for (const headers of [undefined,{}, {'X-Occupancy-Version':''}, {'X-Occupancy-Version':'invalid'},
    {'X-Occupancy-Version':'a'.repeat(64),'x-occupancy-version':'a'.repeat(64)}]) {
    const f=a04();
    f.lists[1].data.items=[];
    f.listHeaders[1]=headers;
    assert.throws(()=>tutoring(f),/incomplete/);
  }
});
test('A-04: incomplete responses, missing pages or the wrong state never free study time',()=>{
  for (const change of [
    f=>{f.slots.meta.completeness='partial'}, f=>{f.lists[1].meta.missingFields=['items']},
    f=>{delete f.lists[0].meta}, f=>{f.lists[0].data.page.nextCursor='more'},
    f=>{delete f.lists[1].data.items}, f=>{f.lists[0].data.items[0].sessions=[]},
    f=>{f.lists[0].data.items[0].state='scheduled'}, f=>{f.lists.pop()},
    f=>{f.lists[1].data.items[0].sessions[0].startAt='invalid'},
  ]) {
    const f=a04();
    change(f);
    assert.throws(()=>tutoring(f),/incomplete|unavailable/);
  }
});
test('both readers require the expected audience, scope and a finite future expiry',()=>{
  for (const [make,read] of [[a03,links],[a04,tutoring]]) {
    for (const change of [
      {audience:'g1.syncnotes'}, {scope:'wrong:read'}, {expiresAt:undefined}, {expiresAt:NaN},
      {expiresAt:Infinity}, {expiresAt:now}, {expiresAt:String(now+1)},
    ]) {
      const f=make();
      Object.assign(f.grant,change);
      assert.throws(()=>read(f),/denied/);
    }
  }
});
test('both readers reject revoked permission and other owners',()=>{
  for(const [make,read] of [[a03,links],[a04,tutoring]]){
    const f=make();f.grant.owner=other;assert.throws(()=>read(f),/denied/);
    const g=make();g.grant.revoked=true;assert.throws(()=>read(g),/denied/);
  }
});
test('intentionally invalid examples lack required keys',()=>{
  const f=a03();delete f.pages[0].data.items[0].referenceId;
  assert.equal(pageSchema(f.pages[0]),false);
  const g=a04();delete g.lists[0].data.items[0].sessions;
  assert.equal(listSchema(g.lists[0]),false);
});
