import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluate, handoff } from "./capacity.ts";

const base = JSON.parse(readFileSync(new URL("./example.json",import.meta.url),"utf8"));
const at = hhmm => "2026-12-17T"+hhmm+":00Z";
function result(change = () => {}) {
  const s = structuredClone(base);
  change(s);
  return evaluate(s);
}
const peak = r => Math.max(...r.rows.map(x => x.requiredKbps));
test("The only shortfall is 20 Mbps for ten minutes",()=>{
  assert.deepEqual(result().rows.filter(r=>r.gapKbps),[{
    start:at("02:40"),end:at("02:50"),pool:"R7-east-gold",
    services:["A","B","C"],keys:["CHG-41","CHG-42","NOC-17"],
    usableKbps:100000,requiredKbps:120000,gapKbps:20000
  }]);
  assert.deepEqual(result().rows.map(r=>r.requiredKbps),[50000,90000,120000,80000,50000]);
});
test("Without the incident both jobs require only 70 Mbps",()=>{
  assert.equal(peak(result(s=>s.events.shift())),70000);
});
test("Each job separately fits, even during the fault",()=>{
  assert.equal(peak(result(s=>s.events.pop())),90000);
  assert.equal(peak(result(s=>s.events.splice(1,1))),80000);
});
test("Adjacent maintenance windows have no overlap in the plan",()=>{
  assert.equal(result(s=>{s.events[2].start=at("02:50");s.events[2].end=at("03:20")}).status,"fits plan");
});
test("A repeated delivery has no effect",()=>{
  assert.deepEqual(result(s=>s.events.push({...s.events[0]})),result());
});
test("Two different alarms for one service consume one reservation",()=>{
  assert.equal(peak(result(s=>s.events.push({...s.events[0],key:"NOC-18"}))),120000);
});
test("A physical pool alias already mapped to the same ID counts once",()=>{
  assert.deepEqual(result(s=>s.services[1].via.push("R7-east-gold")),result());
});
test("Independent transport paths do not contend",()=>{
  const r = result(s=>{s.pools.push({...s.pools[0],id:"R8"}); s.services[2].via=["R8"]});
  assert.equal(peak(r),90000);
  assert.equal(r.status,"fits plan");
});
test("A second bottleneck along the path is checked independently",()=>{
  const r = result(s=>{s.pools.push({id:"tail",up:true,usableKbps:28000});s.services[2].via.push("tail")});
  assert.equal(r.rows.find(x=>x.pool==="tail" && x.requiredKbps).gapKbps,2000);
});
test("An ETA cannot release A's occupied backup",()=>{
  assert.deepEqual(result(s=>s.events[0].eta=at("02:30")),result());
});
test("A fresh observation that A returned to primary removes the forecast deficit",()=>{
  assert.equal(peak(result(s=>s.events[0].state="off-backup")),70000);
});
test("An overrun can defeat a ten-minute delay",()=>{
  function recheck(state) {
    return result(s=>{
      s.asOf=s.snapshotAt=s.events[0].at=at("02:50");
      s.events[1]={key:"CHG-41",service:"B",state,at:s.asOf};
      s.events[2].start=s.asOf; s.events[2].end=at("03:20");
    });
  }
  assert.equal(recheck("on-backup").status,"shortfall");
  assert.equal(recheck("off-backup").status,"fits plan");
  assert.equal(peak(recheck("off-backup")),80000);
});
test("Capacity equality fits and each extra kb/s counts",()=>{
  assert.equal(result(s=>s.pools[0].usableKbps=120000).status,"fits plan");
  assert.equal(result(s=>s.pools[0].usableKbps=119999).rows[2].gapKbps,1);
});
for (const [why,mutate] of Object.entries({
  "unknown capacity":s=>s.pools[0].usableKbps=null,
  "unavailable path":s=>s.pools[0].up=false,
  "missing service minimum":s=>s.services[0].minimumKbps=0,
  "unmapped backup":s=>s.services[1].via=["?"],
  "incomplete inventory":s=>s.complete=false,
  "future snapshot":s=>s.snapshotAt=at("02:21"),
  "stale observation":s=>s.events[0].at=at("02:17"),
  "stale inventory":s=>s.snapshotAt=at("02:10"),
  "scheduled work already started":s=>s.events[1].start=at("02:19"),
  "invalid window":s=>s.events[1].end=s.events[1].start,
  "missing UTC designation":s=>s.asOf=s.asOf.slice(0,-1),
  "conflicting data":s=>s.events.push({...s.events[0],key:"NOC-50",state:"off-backup"}),
  "two versions of an event":s=>s.events.push({...s.events[1],end:at("03:05")}),
  "duplicate inventory ID":s=>s.services.push({...s.services[1]}),
  "unknown circuit":s=>s.events[1].service="D"
})) test("Requires verification for "+why,()=>assert.equal(result(mutate).status,"verify"));

test("Every pair of five-minute-aligned jobs matches an independent one-minute simulation",()=>{
  let checked=0;
  const minute=i=>at((i<60?"02":"03")+":"+String(i%60).padStart(2,"0"));
  for(let b=20;b<=60;b+=5) for(let c=20;c<=60;c+=5) {
    const r=result(s=>{
      s.events[1].start=minute(b);s.events[1].end=minute(b+25);
      s.events[2].start=minute(c);s.events[2].end=minute(c+30);
    });
    for(let i=20;i<90;i++){
      const need=50000+(i>=b && i<b+25?40000:0)+(i>=c && i<c+30?30000:0);
      const slices=r.rows.filter(x=>x.start<=minute(i) && x.end>minute(i));
      assert.equal(slices.length,1);
      assert.equal(slices[0].gapKbps,Math.max(0,need-100000));
      checked++;
    }
  }
  assert.equal(checked,5670);
});
const target={pool:"R7-east-gold",change:"CHG-42",revision:"v3"};
const review={...target,id:"OPS-91",open:true,eligible:true,acceptedBy:"Sam"};
test("A qualified explicit acceptance for this revision transfers the review",()=>{
  assert.equal(handoff("Maya",target,[review],"complete").responsible,"Sam");
});
test("Partial Graph data cannot transfer ownership",()=>{
  assert.equal(handoff("Maya",target,[review],"partial").responsible,"Maya");
});
test("Stale, ambiguous, closed, unmatched or unaccepted tasks remain with the current owner",()=>{
  for (const list of [[],[review,review],...[{open:false},{eligible:false},{revision:"v1"},
    {pool:"R8"},{change:"CHG-41"},{acceptedBy:""}].map(p=>[{...review,...p}])])
    assert.equal(handoff("Maya",target,list,"complete").responsible,"Maya");
});

