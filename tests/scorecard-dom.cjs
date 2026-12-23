// Agent Scorecard: run and review metrics, score bands and the threshold suggestion, in the real board code.
// Run with NODE_PATH pointing to a temporary linkedom installation.
const {parseHTML}=require('linkedom');const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('healthforcehub-pm.html','utf8');const {window}=parseHTML(html);
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{get(){return this.querySelector('option[selected]')?.value??this.querySelector('option')?.value??'';},set(v){this.querySelectorAll('option').forEach(o=>{if(o.value===v)o.setAttribute('selected','');else o.removeAttribute('selected');});},configurable:true});
const cache=new Map([['emr-tasks','[]'],['emr-members','[]'],['emr-projects','[]']]);
const ctx=vm.createContext({document:window.document,window,navigator:{clipboard:{writeText:async()=>{}}},URL,console,setTimeout:()=>{},clearTimeout:()=>{},alert:()=>{},confirm:()=>true,localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)}});
vm.runInContext([...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n'),ctx);
const run=c=>vm.runInContext(c,ctx),doc=window.document,J=v=>JSON.parse(JSON.stringify(v));

// Empty board: renders, suggests waiting.
run("switchTab('scorecard')");
assert.match(doc.getElementById('scorecard-view').innerHTML,/Agent Scorecard/);
assert.equal(J(run('scorecardData()')).suggestion.kind,'wait');

// 6 agent tasks from tickets scored 70-79: 2 approved first time, 4 needed changes -> suggest raising.
run(`(()=>{const now=Date.now(),iso=x=>new Date(x).toISOString();
  for(let i=0;i<6;i++){
    const tk=normalizeTicketInput({title:'T'+i,source:'cs-vela',externalId:'S'+i});tk.score={value:72,recommendation:'agent',blocked:[],reasons:[]};tk.status='routed';
    const t=normalizeTask({id:'a'+i,title:'Task '+i,desc:'',module:'',status:'testing',priority:'Low',assignee:'',due:'',progress:0,storyPoints:0,sprintId:'',projectId:'',notes:'',blockedBy:[],comments:[],
      delivery:{...defaultDelivery(),ticketId:tk.id,
        agentHistory:[{key:'k'+i,mode:'claude',revision:0,startedAt:iso(now-3*864e5),finishedAt:iso(now-3*864e5+12*6e4),status:'completed'}].concat(i===5?[{key:'f'+i,mode:'claude',revision:0,startedAt:iso(now-2*864e5),finishedAt:iso(now-2*864e5+6e4),status:'failed',failure:'Claude hit its usage limit'}]:[]),
        reviewHistory:[{at:iso(now-2*864e5),by:'James',decision:i<2?'approved':'changes_requested'}],revisions:i<2?[]:[{n:1}]}});
    tk.routing={decision:'agent',score:72,taskId:t.id,by:'x',at:iso(now)};tickets.push(tk);tasks.push(t);
  }
  // A dry run and an old run outside 30 days.
  tasks.find(t=>t.id==='a0').delivery.agentHistory.push({key:'dry',mode:'dry_run',startedAt:iso(now-864e5),finishedAt:iso(now-864e5),status:'completed'});
  tasks.find(t=>t.id==='a1').delivery.agentHistory.push({key:'old',mode:'claude',startedAt:iso(now-60*864e5),finishedAt:iso(now-60*864e5),status:'failed'});
})()`);
let x=J(run('scorecardData(90)'));
assert.equal(x.real,8);assert.equal(x.dry,1);assert.equal(x.done,6);assert.equal(x.failed,2);
assert.equal(x.reviewed,6);assert.equal(x.firstPass,2);
assert.equal(Math.round(x.toPr/6e4),12,'median 12 minutes to PR');
assert.equal(x.avgRevisions.toFixed(2),'0.67');
const band=x.bands.find(b=>b.lo===70);assert.equal(band.n,6);assert.equal(band.firstPass,2);assert.equal(band.failedTasks,2,'the 60-day-old failure counts in 90 days');
assert.equal(x.suggestion.kind,'raise');assert.equal(x.suggestion.to,80);
assert.ok(x.reasons.some(([k])=>k==='Claude hit its usage limit'),JSON.stringify(x.reasons));
x=J(run('scorecardData(30)'));assert.equal(x.real,7,'old run excluded from 30 days');
// Mostly approved -> keep or lower.
run(`tasks.forEach(t=>{if(t.delivery.reviewHistory)t.delivery.reviewHistory=[{decision:'approved'}];});`);
assert.equal(J(run('scorecardData(90)')).suggestion.kind,'keep','6 is below the 8 needed to suggest lowering');
run("renderScorecard()");
const v=doc.getElementById('scorecard-view').innerHTML;
assert.match(v,/Approved first time/);assert.match(v,/Do ticket scores predict success/);assert.match(v,/Runs per week/);
console.log('scorecard tests passed');
