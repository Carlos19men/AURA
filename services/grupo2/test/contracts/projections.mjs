// Consumer expectations only. No network, credentials or production authorization.
import { now, student } from './fixtures.mjs';

function permission(grant, scope) {
  if (grant.revoked || grant.scope!==scope || grant.owner!==student || grant.expiresAt<=now) throw Error('denied');
}

export function links({audit,pages,again,grant}) {
  permission(grant,'refcheck:read');
  if (!audit||!pages||!again) throw Error('unavailable');
  if (!grant.completed || grant.document!=='draft-01') throw Error('denied');
  for (const {data:a} of [audit,again]) {
    if (a.ownerId!==grant.owner || a.access!=='owner' || a.auditId!==grant.auditId ||
        a.version!==grant.version || Date.parse(a.expiresAt)<=now) throw Error('stale');
  }
  const seen=new Set();
  const items=pages.flatMap(({data,meta},i)=>{
    const next=data.page.nextCursor;
    if (meta.completeness!=='complete'||meta.missingFields.length||data.items.length>50||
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

export function tutoring({slots,lists,grant}) {
  permission(grant,'boomerang:read');
  if (!slots||!lists||lists.length!==2)throw Error('unavailable');
  const windows=slots.data.windows.map(({startAt:start,endAt:end})=>({start,end}));
  const seen=new Map();
  for (const {data} of lists) {
    if(data.page.nextCursor!==null)throw Error('incomplete');
    for(const x of data.items){
      for(const s of x.sessions){
        const key=s.sessionId;
        const old=seen.get(key);
        if(old && old.version!==x.version)throw Error('stale');
        if(x.state==='cancelled'||['cancelled','not_held','completed'].includes(s.state))continue;
        if(!['confirmed','scheduled'].includes(x.state))continue;
        const start=Math.max(Date.parse(slots.data.from),Date.parse(s.startAt));
        const end=Math.min(Date.parse(slots.data.to),Date.parse(s.endAt));
        if(start<end)seen.set(key,{version:x.version,state:x.state,
          interval:{start:new Date(start).toISOString(),end:new Date(end).toISOString()}});
      }
    }
  }
  return {windows,sessions:Array.from(seen.values(),({state,interval})=>({state,interval}))};
}
