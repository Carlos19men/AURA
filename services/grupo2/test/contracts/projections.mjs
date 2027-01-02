// Consumer expectations only. No network, credentials or production authorization.
import { now, student } from './fixtures.mjs';

function permission(grant, service) {
  if (!grant || grant.revoked!==false || grant.audience!=='g2.'+service || grant.scope!==service+':read' ||
      grant.owner!==student || !Number.isFinite(grant.expiresAt) || grant.expiresAt<=now) throw Error('denied');
}

function complete(meta) {
  return meta?.completeness==='complete' && Array.isArray(meta.missingFields) && !meta.missingFields.length;
}

export function links({operation,audit,pages,again,grant}) {
  permission(grant,'refcheck');
  if (!audit||!pages||!again) throw Error('unavailable');
  const proof=operation?.data;
  if (!grant.completed || grant.document!=='draft-01' || grant.purpose!=='veritas' || !complete(operation?.meta) ||
      !proof?.operationId || proof.operationId!==grant.operationId || proof.kind!=='refcheck_iniciar_auditoria' ||
      proof.status!=='succeeded' || !proof.resultRefs?.some(r=>r.kind==='audit' && r.resourceId===grant.auditId)) throw Error('denied');
  if (!(Date.parse(proof.expiresAt)>now)) throw Error('stale');
  for (const {data:a} of [audit,again]) {
    if (a.ownerId!==grant.owner || a.access!=='owner' || a.auditId!==grant.auditId ||
        a.version!==grant.version || !(Date.parse(a.expiresAt)>now)) throw Error('stale');
  }
  const seen=new Set();
  const items=pages.flatMap(({data,meta},i)=>{
    const next=data.page.nextCursor;
    if (!complete(meta)||data.items.length>50||
        seen.has(next)||(next===null)!==(i===pages.length-1)) throw Error('incomplete');
    seen.add(next);
    return data.items;
  });
  if(items.length!==audit.data.summary.total||new Set(items.map(x=>x.referenceId)).size!==items.length)throw Error('incomplete');
  const eligible=items.filter(ref=>{
    const doi=ref.matchedRecord?.record.doi?.toLowerCase();
    if(!doi || ref.status!=='verified'||ref.needsManualReview||ref.discrepancies.length||ref.duplicateOf)return false;
    if(ref.parsed.doi && ref.parsed.doi.toLowerCase()!==doi)return false;
    return !items.some(x=>x!==ref && (x.duplicateOf===ref.referenceId||
      x.parsed.doi?.toLowerCase()===doi||x.matchedRecord?.record.doi?.toLowerCase()===doi));
  });
  return {auditId:grant.auditId,version:grant.version,links:eligible.map(({referenceId,version,matchedRecord:m})=>
    ({referenceId,version,doi:m.record.doi,source:m.source,retrievedAt:m.retrievedAt}))};
}

export function tutoring({slots,lists,listHeaders,grant}) {
  permission(grant,'boomerang');
  if (!slots || !Array.isArray(lists) || lists.length!==2) throw Error('unavailable');
  if (!complete(slots.meta) || !Array.isArray(slots.data?.windows) ||
      !Array.isArray(listHeaders) || listHeaders.length!==lists.length) throw Error('incomplete');
  const versions=listHeaders.map(headers=>new Headers(headers).get('X-Occupancy-Version'));
  if (!versions.every(v=>v && /^[0-9a-f]{64}$/.test(v))) throw Error('incomplete');
  if (versions[0]!==versions[1]) throw Error('stale');
  const windows=slots.data.windows.map(({startAt:start,endAt:end})=>({start,end}));
  const seen=new Map();
  for (const [i,list] of lists.entries()) {
    const data=list?.data;
    if (!complete(list?.meta) || data?.page?.nextCursor!==null || !Array.isArray(data.items) ||
        data.items.length>50) throw Error('incomplete');
    for(const x of data.items){
      if (x?.state!==['confirmed','scheduled'][i] || !Array.isArray(x.sessions) || !x.sessions.length) throw Error('incomplete');
      for(const s of x.sessions){
        const key=s.sessionId;
        const old=seen.get(key);
        if(old && old.version!==x.version)throw Error('stale');
        if(['cancelled','not_held','completed'].includes(s.state))continue;
        if(!['proposed','scheduled'].includes(s.state) || !(Date.parse(s.startAt)<Date.parse(s.endAt))) throw Error('incomplete');
        const start=Math.max(Date.parse(slots.data.from),Date.parse(s.startAt));
        const end=Math.min(Date.parse(slots.data.to),Date.parse(s.endAt));
        if(start<end)seen.set(key,{version:x.version,state:x.state,
          interval:{start:new Date(start).toISOString(),end:new Date(end).toISOString()}});
      }
    }
  }
  return {windows,sessions:Array.from(seen.values(),({state,interval})=>({state,interval}))};
}
