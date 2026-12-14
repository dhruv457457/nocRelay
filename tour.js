// Rehearsal shell only. No product API or network requests.
(()=>{
const chapters=/* CHAPTERS */;
let pos=0,state=0,delay=9,checks=[false,false,false],saved=false,owner="Maya",draft="";
const tour=el("tour"),quick=document.querySelector("main:not(#tour)");
const btn=el("mode"),route=el("route"),surface=el("surface"),variants=el("variant");
const makeTable=(rows,cols=["Record","Evidence","State"])=>'<table><thead><tr>'+cols.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
const tip=(message,kind="")=>'<div class="note '+kind+'">'+message+'</div>';
const shifted=(v,n)=>iso(Date.parse(v)+n*60000);
function plan(step,scenario){
 const s=structuredClone(sample);
 let [a,b,c]=s.events;
 if(step===1){if(scenario===1)s.events.shift();else s.events.push({...a,key:"ZBX-102"})}
 if(step===2){
  if(scenario===1)s.events.splice(1,1);
  if(scenario===2){s.pools.push({...s.pools[0],id:"R8"});s.services[2].via=["R8"]}
  if(scenario===3)s.snapshotAt=stamp("02:10");
 }
 if(step===4){c.start=shifted(c.start,delay);c.end=shifted(c.end,delay)}
 if(step===6||step===8){
  const released=step===8&&scenario!==2;
  c.start=s.asOf=s.snapshotAt=a.at=stamp(step===6?"02:50":"02:55");
  c.end=shifted(c.start,30);
  s.events[1]={key:b.key,service:b.service,state:released?"off-backup":"on-backup",at:step===6&&scenario===2?stamp("02:45"):s.asOf};
  if(step===6&&scenario===1)s.complete=false;
 }
 return [s,evaluate(s)];
}
function calc(){
 const [s,r]=plan(pos,state);
 if(!r.rows.length)return {title:"Verification required",tag:"Hold",html:tip(r.reasons.join(" "),"cut"),blocked:true};
 const row=r.rows.reduce((a,b)=>a.requiredKbps>b.requiredKbps?a:b);
 const gap=row.gapKbps/1000,used=row.requiredKbps/1000,fit=!gap;
 const msg=gap?gap+" Mbps short":(100-used)+" Mbps to spare";
 let html='<div class="loadbar" role="img" aria-label="Peak R7 demand '+used+' Mbps on 100 Mbps">'+row.services.map(id=>{
  const n=s.services.find(v=>v.id===id).minimumKbps/1000;
  return '<span class="service'+id+'" style="width:'+n/1.2+'%">'+id+' · '+n+'</span>'
 }).join('')+'</div><div class="line"><small>Peak on R7 · '+used+' Mbps</small><small>Capacity marker · 100 Mbps</small></div>';
 const measures=s.services.map((v,i)=>{
  const evt=s.events.find(e=>e.service===v.id);
  const status=!evt?'Primary':evt.state==='planned'?time(evt.start)+'–'+time(evt.end):evt.state==="off-backup"?"Released":"On backup";
  return [v.id+' · '+(evt?.key||'No booking'),status,(v.via[0]==="R8"?"R8":"R7")+' · '+v.minimumKbps/1000+' Mbps']
 });
 html+=makeTable(measures,["Service","Window UTC","Commitment"]);
 if(gap)html+=tip(time(row.start)+'–'+time(row.end)+' UTC · '+(minutes(row.end)-minutes(row.start))+' min above capacity. No observed customer loss is implied.',"cut");
 else html+=tip(pos===4?"Conditional fit. Verify release before work starts.":pos===8?"Rechecked at 02:55 UTC. Proposed end 03:25 UTC.":"No shortfall under this plan.","go");
 return {title:msg,tag:fit?"Fits plan":"Shortfall",html,blocked:!fit};
}
function render(){
 const [name,place,clock,span,person,badge,heading,copy,cta,line,rows,examples]=chapters[pos];
 el('place').textContent=place+" · "+clock+" UTC";
 el('say').textContent='“'+line+'”';el('duration').textContent="Narration  /  "+span;
 [...route.children].forEach((b,i)=>{if(pos===i)b.setAttribute("aria-current","step");else b.removeAttribute("aria-current")});
 let label=badge,title=heading,blurb=copy,content=makeTable(rows),action=cta,disabled=false;
 let tone="";const alt=examples[state-1];
 if([2,4,6,8].includes(pos)){
  const c=calc();content=c.html;title=c.title;label=c.tag;tone=c.blocked?"":"fit";
  if(pos===4){content='<label>Delay CHG-42 by '+delay+' min<input aria-label="Start delay in minutes" type="range" id="move" min="0" max="10" step="1" value="'+delay+'"></label>'+content;disabled=c.blocked}
  if(pos===8){disabled=c.blocked;content+=tip("Sam owns OPS-91 · The change authority must approve the 02:55–03:25 revision.") }
 }
 if(pos===0)content+=tip("3 of 3 service paths mapped · R7 eastbound · Gold class · 100 Mbps usable.","go");
 if(pos===1){const [s,r]=plan(1,state);const v=r.rows[0];content+=tip(state===1?"No current diversion.":"Current reservation · "+v.requiredKbps/1000+" Mbps for A, counted once. Only a modeled forecast can include B and C.")}
 if(pos===3)content+=tip("One matching review. Reuse OPS-91 and retain the original decision deadline.");
 if(pos===5)content+=tip("Review owner · "+owner+" · Reply pending · 5 min until cutoff.");
 if(pos===7){
   content=["02:54:20 · B is routed via its primary circuit.","02:54:35 · End-to-end service check passed.","02:54:50 · R7 ledger confirms release of 40 Mbps."].map((txt,i)=>'<label class="check"><input type="checkbox" data-proof="'+i+'" '+(checks[i]?"checked":"")+'>'+txt+'</label>').join('')+tip("All three checks must pass. The sample observations expire after 120 seconds.");
   disabled=!checks.every(Boolean);
 }
 if(pos===9){
   content+='<label>Internal shift note<textarea rows="4" id="memo"></textarea></label>';
   if(saved){label="Draft saved in this session";tone="fit";action="Replay demo";content+=tip("Draft retained in memory. No page was published or message sent.","go")}
 }
 if(alt){
  title=alt[0];blurb=alt[1];label="Alternative";tone="verify";action="Return to main story";disabled=false;
  if(!(pos===2||pos===1&&state===1||pos===6||pos===8&&state===2))content=tip("This is a separate test case. Returning to the main story restores the original inputs.");
  if(pos===1&&state===1)content=calc().html;
 }
 const foot=alt?"Test case · no changes applied":pos===4&&disabled?"Move to 02:50 to remove the overlap.":pos===7?"Evidence required · "+checks.filter(Boolean).length+" / 3":pos===9?"Internal audience only":"Demo action · simulated";
 surface.innerHTML='<div class="line"><span class="badge '+tone+'">'+label+'</span><small>'+person+'</small></div><h2>'+title+'</h2><p class="muted">'+blurb+'</p>'+content+'<div class="line commands"><small id="footmsg">'+foot+'</small><button type="button" id="forward" '+(disabled?"disabled":"")+'>'+action+' →</button></div>';
 if(el("memo")){
   el("memo").value=draft||"CHG-42 moved from 02:40 to 02:55 after a 20 Mbps conflict. Sam reviewed WO-8 and DGL-07 v3. B released 40 Mbps. The change manager approved the revised slot. C returned to primary. A remains on backup under NOC-17.";
   el("memo").readOnly=saved;
   el('memo').oninput=e=>{draft=e.target.value;el('forward').disabled=!draft.trim()}
 }
 if(el("move"))el("move").oninput=e=>{
   delay=Number(e.target.value);
   const c=calc();surface.querySelector("h2").textContent=c.title;surface.querySelector(".badge").textContent=c.tag;
   surface.querySelector(".badge").className="badge "+(c.blocked?"":"fit");
   surface.querySelector("label").firstChild.textContent="Delay CHG-42 by "+delay+" min";
   const fragment=document.createElement('div');fragment.innerHTML=c.html;
   while(surface.querySelector('label').nextElementSibling!==surface.querySelector('.commands'))surface.querySelector('label').nextElementSibling.remove();
   surface.querySelector('.commands').before(...fragment.children);
   el('forward').disabled=c.blocked;el('footmsg').textContent=c.blocked?"Move to 02:50 to remove the overlap.":"The change manager must authorize this slot.";
 };
 for(const box of surface.querySelectorAll("[data-proof]"))box.onchange=()=>{
    checks[Number(box.dataset.proof)]=box.checked;el('forward').disabled=!checks.every(Boolean);
    el("footmsg").textContent="Evidence required · "+checks.filter(Boolean).length+" / 3"
 };
 el("forward").onclick=()=>{
  if(state){state=0;variants.value=0;render();return}
  if(pos===5){
   const t={change:"CHG-42",revision:"v2",pool:"R7-east-gold"};
   owner=handoff("Maya",t,[{...t,id:"OPS-91",open:true,eligible:true,acceptedBy:"Sam"}],"complete").responsible;
   if(owner!=="Sam")return;
  }
  if(pos===9&&!saved){draft=el('memo').value;saved=true;render();return}
  go((pos+1)%chapters.length)
 }
}
function go(n){
 pos=n;state=0;owner=n>5?"Sam":"Maya";delay=9;checks=[false,false,false];saved=false;draft="";
 variants.replaceChildren(...["Main story",...chapters[n][11].map(r=>r[0])].map((t,i)=>new Option(t,String(i))));
 render();
 if(!tour.hidden&&window.innerWidth<821)el("place").scrollIntoView({block:'start'});
}
chapters.forEach(([name],i)=>{const b=document.createElement('button');b.innerHTML='<span>'+String(i+1).padStart(2,'0')+'</span>'+name;b.onclick=()=>go(i);route.append(b)});
variants.onchange=()=>{state=Number(variants.value);render()};
el("restart").onclick=()=>go(0);
function toggle(guided){tour.hidden=!guided;quick.hidden=guided;btn.textContent=guided?"Capacity replay":"Guided demo";if(guided)render();else show();window.scrollTo(0,0)}
btn.onclick=()=>toggle(tour.hidden);
go(0);toggle(location.hash!=="#capacity");
})();
