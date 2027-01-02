import { readFileSync } from 'node:fs';

export const now = Date.parse('2026-12-12T14:00:00Z');
export const student = 'student-example-01';
export const other = 'student-example-02';
const stamp = new Date(now).toISOString();
export const specs = Object.fromEntries(['refcheck','boomerang'].map(service => {
  const file = new URL('../../../../contracts/grupo2/' + service + '.openapi.json', import.meta.url);
  return [service, JSON.parse(readFileSync(file, 'utf8'))];
}));

export function response(service, path) {
  return specs[service].paths['/api/v1/'+service+path].get.responses[200].content['application/json'];
}
export const header = '/auditorias/{auditId}';
export const references = header + '/referencias';
export const availability = '/disponibilidad';
export const exchanges = '/intercambios';
function example(service,path,requestId) {
  const value=structuredClone(response(service,path).example);
  Object.assign(value.meta, {requestId,generatedAt:stamp});
  return value;
}

export function a03() {
  const audit=example('refcheck',header,'audit');
  const operation=example('refcheck','/operaciones/{operationId}','operation');
  Object.assign(operation.data,{
    status:'succeeded',progress:{completed:51,total:51,unit:'references'},
    resultRefs:[{kind:'audit',resourceId:audit.data.auditId,url:'/api/v1/refcheck/auditorias/'+audit.data.auditId}],
  });
  const template=example('refcheck',references,'references');
  const [discrepant,doubtful]=template.data.items;
  // Use one coherent local catalog snapshot, not the disconnected examples from the contract.
  audit.data.sourceCoverage[2]={source:'sib_local',state:'used',basis:'manual_load',dataAsOf:'2026-12-08T10:00:00Z'};
  audit.meta.warnings=['Cobertura parcial del catálogo local por carga manual.'];
  audit.meta.missingFields=['sourceCoverage.sib_local'];
  audit.data.summary={total:51,needsManualReview:1,byStatus:{
    verified:48,duplicate:1,with_discrepancies:1,doubtful:1,not_found:0,unverifiable:0,wrong_doi:0,
  }};
  const items=Array.from({length:51},(_,i)=>{
    const position=i+1;
    const entry=structuredClone(position===4?doubtful:discrepant);
    Object.assign(entry,{position,referenceId:'ref-'+position});
    if(position===4 || position===3)return entry;
    const doi=position===1?'10.0000/unique':position===2||position===51?'10.0000/repeated':null;
    const title='Publicación sintética '+(position===51?2:position);
    Object.assign(entry.parsed,{title,doi});
    entry.rawText='Autor de Ejemplo, A. (2021). '+title+(doi?' https://doi.org/'+doi:'');
    entry.discrepancies=[];
    entry.status=position===51?'duplicate':'verified';
    entry.duplicateOf=position===51?'ref-2':null;
    const candidate=entry.matchedRecord;
    Object.assign(candidate,{record:structuredClone(entry.parsed),candidateId:'match-'+position,
      source:doi?'crossref':'openalex',sourceRecordId:doi||'synthetic-'+position,url:doi?'https://doi.org/'+doi:null});
    if(!doi){
      entry.checkedSources[0].outcome='no_match';
      entry.checkedSources[1].outcome='matched';
    }
    entry.candidates=[structuredClone(candidate)];
    if(entry.duplicateOf){
      entry.matchedRecord=null;entry.matchProbability=null;entry.candidates=[];
      for(const check of entry.checkedSources)check.outcome='not_queried';
    }
    return entry;
  });
  const pages=[items.slice(0,50),items.slice(50)].map((part,i)=>({
    data:{items:part,page:{nextCursor:i===0?'cursor-50':null}},
    meta:{...template.meta,requestId:'page-'+i},
  }));
  return {operation,audit,pages,again:structuredClone(audit),grant:{
    audience:'g2.refcheck',purpose:'veritas',operationId:operation.data.operationId,
    owner:student,document:'draft-01',scope:'refcheck:read',auditId:audit.data.auditId,
    completed:true,version:1,revoked:false,expiresAt:now+60000,
  }};
}

export function a04() {
  const slots=example('boomerang',availability,'availability');
  slots.data.basis.readAt=stamp;
  const lists=['confirmed','scheduled'].map((state,i)=>{
    const list=example('boomerang',exchanges,state);
    const item=list.data.items[0];
    const session=item.sessions[0];
    Object.assign(item,{state,kind:'chain',participantCount:2,exchangeId:'exchange-'+i,
      version:2+i,updatedAt:'2026-12-10T13:00:00Z',myResponse:'accepted',pendingResponses:0,sessions:[session]});
    Object.assign(session,{sessionId:'session-'+i,state:i?'scheduled':'proposed',
      startAt:i?'2026-12-15T10:00:00-04:00':'2026-12-14T14:00:00-04:00',
      endAt:i?'2026-12-15T11:00:00-04:00':'2026-12-14T15:00:00-04:00',
      meetingUrl:i?'https://example.invalid/private':null});
    list.data.items=[item];
    return list;
  });
  // HTTP metadata stays outside the two OpenAPI response bodies.
  const listHeaders=lists.map(()=>({'X-Occupancy-Version':'a'.repeat(64)}));
  return {slots,lists,listHeaders,grant:{
    owner:student,audience:'g2.boomerang',scope:'boomerang:read',revoked:false,expiresAt:now+60000,
  }};
}
