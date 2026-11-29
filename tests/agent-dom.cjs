// End-to-end board flow for agent runs with the /api endpoints mocked.
// Run with NODE_PATH pointing to a temporary linkedom installation (same as delivery-dom.cjs).
const {parseHTML} = require('linkedom');
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync('healthforcehub-pm.html','utf8');
const {window} = parseHTML(html);
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{
  get(){return this.querySelector('option[selected]')?.value || this.querySelector('option')?.value || '';},
  set(value){this.querySelectorAll('option').forEach(o=>{if(o.value===value)o.setAttribute('selected','');else o.removeAttribute('selected');});},
  configurable:true
});
const cache=new Map([['emr-tasks','[]'],['emr-members','[]'],['emr-projects','[]']]);
const alerts=[],requests=[];
let statusReply={found:false,status:'pending',conclusion:null,runUrl:null,boardStatus:'queued',pr:null};
let runReply={status:202,body:{runKey:'abcdef0123456789',repo:'akidwai/target-repo',baseBranch:'main',branch:'hfh-agent/abcdef0123456789',startedAt:new Date().toISOString()}};
async function fetch(url,opts={}){
  requests.push({url,opts});
  const r=url.startsWith('/api/agent-run')?runReply:{status:200,body:statusReply};
  return {ok:r.status<300,status:r.status,json:async()=>r.body};
}
const context=vm.createContext({document:window.document,window,navigator:{clipboard:{writeText:async()=>{}}},URL,console,fetch,location:{protocol:'https:'},
  setTimeout:()=>{},clearTimeout:()=>{},alert:m=>alerts.push(m),confirm:()=>{throw new Error('confirm() must not be used');},prompt:()=>{throw new Error('prompt() must not be used');},
  localStorage:{getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)}});
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n');
vm.runInContext(scripts,context);
const run=code=>vm.runInContext(code,context);
const doc=window.document;
const J=v=>JSON.parse(JSON.stringify(v));
const msg=()=>doc.getElementById('d-agent-msg').textContent;
const confirmBox=()=>doc.getElementById('d-agent-confirm');

(async()=>{
  // Guard rails before anything reaches the API.
  run("openModal(); document.getElementById('f-title').value='Agent task';");
  run('startAgentRun()');
  assert.match(msg(),/repository URL/);
  run("document.getElementById('d-repo').value='https://github.com/akidwai/target-repo';");
  run('startAgentRun()');
  assert.match(msg(),/reviewer/);
  run("document.getElementById('d-reviewer').value=members[0].id;");
  run('startAgentRun()');
  assert.match(msg(),/acceptance criteria/);
  assert.equal(confirmBox().style.display,'none');
  assert.equal(requests.length,0);

  // Start a run.
  run("document.getElementById('d-criteria').value='Widget books an appointment';document.getElementById('d-objective').value='Build the booking widget';");
  run('startAgentRun()');
  assert.equal(confirmBox().style.display,'block','in-page confirmation shown');
  assert.match(confirmBox().innerHTML,/Start an agent run on akidwai\/target-repo/);
  assert.match(confirmBox().innerHTML,/Dry run: free pipeline test/);
  // Cancel leaves nothing started.
  run('hideAgentConfirm()');
  assert.equal(confirmBox().style.display,'none');
  run('startAgentRun()');
  await run('confirmAgentRun()');
  assert.match(msg(),/Enter the agent run passphrase/);
  assert.equal(requests.length,0);
  run("document.getElementById('d-agent-pass').value='open sesame'");
  await run('confirmAgentRun()');
  assert.equal(requests.length,1);
  assert.equal(doc.getElementById('task-overlay').classList.contains('open'),true,'modal stays open to show the result');
  assert.match(msg(),/Agent run started/);
  const sent=JSON.parse(requests[0].opts.body);
  assert.equal(sent.repo,'akidwai/target-repo');
  assert.equal(sent.passphrase,'open sesame');
  assert.equal(sent.mode,'claude','real run is the default');
  assert.match(sent.brief,/Build the booking widget/);
  assert.match(sent.brief,/Widget books an appointment/);
  assert.equal(cache.get('emr-agent-pass'),'open sesame');
  const id=run("tasks.find(t=>t.title==='Agent task').id");
  const task=()=>run(`tasks.find(t=>t.id==='${id}')`);
  assert.equal(task().delivery.agentRun.key,'abcdef0123456789');
  assert.equal(task().delivery.agentStatus,'queued');
  assert.equal(task().status,'inprogress');
  assert.match(run("agentRuns[0].externalKey"),/abcdef/);
  assert.match(doc.getElementById('board-view').innerHTML,/Agent: Queued/);

  // A second start while active is refused.
  run(`openModal('${id}')`);
  assert.equal(doc.getElementById('d-run-agent').disabled,true);
  run('startAgentRun()');
  assert.match(msg(),/already in progress/);
  run('closeModal()');

  // Unchanged poll does not rewrite the task.
  const savedBefore=cache.get('emr-tasks');
  await run('pollAgentRuns(true)');
  assert.equal(cache.get('emr-tasks'),savedBefore);
  assert.match(requests.at(-1).url,/agent-status\?repo=akidwai%2Ftarget-repo&key=abcdef0123456789/);
  assert.equal(requests.at(-1).opts.headers['x-agent-passphrase'],'open sesame');

  // Running, then completed with a draft PR.
  statusReply={found:true,status:'in_progress',conclusion:null,runUrl:'https://github.com/akidwai/target-repo/actions/runs/9',boardStatus:'running',pr:null};
  await run('pollAgentRuns(true)');
  assert.equal(task().delivery.agentStatus,'running');
  statusReply={found:true,status:'completed',conclusion:'success',runUrl:'https://github.com/akidwai/target-repo/actions/runs/9',boardStatus:'completed',
    pr:{url:'https://github.com/akidwai/target-repo/pull/12',number:12,state:'open',draft:true,branch:'hfh-agent/abcdef0123456789',sha:'f00d',summary:'## Summary\nAdded widget <script>x</script>'}};
  run(`openModal('${id}')`);
  await run('pollAgentRuns(true)');
  const d=task().delivery;
  assert.equal(d.agentStatus,'completed');
  assert.equal(d.prUrl,'https://github.com/akidwai/target-repo/pull/12');
  assert.equal(d.commit,'f00d');
  assert.equal(d.reviewStatus,'pending');
  assert.equal(d.reviewKind,'implementation');
  assert.equal(task().status,'testing');
  assert.deepEqual([...d.evidence.map(e=>e.id)].sort(),['agent-log-abcdef0123456789','agent-pr-abcdef0123456789','agent-summary-abcdef0123456789']);
  assert.equal(doc.getElementById('d-pr').value,'https://github.com/akidwai/target-repo/pull/12','open modal picks up agent results');
  assert.equal(run('evidenceBuffer.length'),3);
  assert.ok(!doc.getElementById('d-evidence-list').innerHTML.includes('<script>x'),'agent summary is escaped');
  assert.equal(run("agentRuns[0].status"),'completed');
  run('closeModal()');
  run("switchTab('reviews')");
  assert.match(doc.getElementById('reviews-view').innerHTML,/Agent run: <strong>PR ready/);

  // Finished runs stop polling and evidence is not duplicated.
  const n=requests.length;
  await run('pollAgentRuns(true)');
  assert.equal(requests.length,n);

  // Reviewer can approve and close using agent evidence.
  run(`currentUser=members[0].name; decideReview('${id}','approved','Reviewed PR 12'); openModal('${id}'); document.getElementById('f-status').value='done'; saveTask();`);
  assert.equal(task().status,'done');

  // No-change and timeout paths via the pure status applier.
  // A failed run records why, and shows it in the review question, the run panel and the Kanban card.
  run(`globalThis.fz={id:'fz',title:'fz',status:'inprogress',priority:'Low',project:'',module:'',delivery:{...defaultDelivery(),reviewer:members[0].id,evidence:[],agentRun:{key:'f0f0f0f0',repo:'a/b',branch:'hfh-agent/f0f0f0f0',status:'running',startedAt:new Date().toISOString()}}}`);
  run("applyAgentStatus(fz,{found:true,status:'completed',conclusion:'failure',runUrl:'https://github.com/a/b/actions/runs/7',boardStatus:'failed',failure:{step:'Run Claude Code',message:'401 Invalid bearer token'},pr:null})");
  assert.equal(run('agentFailureText(fz.delivery.agentRun)'),'Failed at "Run Claude Code": 401 Invalid bearer token');
  assert.match(run('fz.delivery.reviewQuestion'),/Reason: Failed at "Run Claude Code": 401 Invalid bearer token\./);
  assert.match(run('agentRunLinks(fz.delivery.agentRun)'),/401 Invalid bearer token/);
  assert.match(run('agentRunLinks({...fz.delivery.agentRun,failure:{step:\'<b>x</b>\',message:\'\'}})'),/&lt;b&gt;/);
  assert.equal(run("agentFailureText({status:'running',failure:{step:'x'}})"),'');
  run(`globalThis.w={id:'w',title:'w',status:'inprogress',delivery:{...defaultDelivery(),reviewer:members[0].id,evidence:[],agentRun:{key:'k1k1k1k1',repo:'a/b',branch:'hfh-agent/k1k1k1k1',status:'queued',startedAt:new Date(Date.now()-20*60*1000).toISOString()}}}`);
  assert.equal(run("applyAgentStatus(w,{found:false,boardStatus:'queued'})"),true);
  assert.equal(run('w.delivery.agentStatus'),'failed');
  assert.equal(run('w.delivery.reviewKind'),'question');
  assert.match(run('w.delivery.agentRun.error'),/did not start/);
  run(`w.delivery.agentRun={key:'k2k2k2k2',repo:'a/b',branch:'x',status:'running',startedAt:new Date().toISOString()};`);
  assert.equal(run("applyAgentStatus(w,{found:true,status:'completed',conclusion:'success',boardStatus:'needs_human',pr:null})"),true);
  assert.equal(run('w.delivery.agentStatus'),'needs_human');
  assert.match(run('w.delivery.reviewQuestion'),/without changing any files/);
  // A later successful run clears the agent-written question; a user-written one is kept.
  run(`w.delivery.agentRun={key:'k3k3k3k3',repo:'a/b',branch:'x',status:'running',startedAt:new Date().toISOString()};`);
  run("applyAgentStatus(w,{found:true,status:'completed',conclusion:'success',runUrl:'https://github.com/a/b/actions/runs/3',boardStatus:'completed',pr:{url:'https://github.com/a/b/pull/3',number:3,branch:'x',sha:'s'}})");
  assert.equal(run('w.delivery.reviewQuestion'),'');
  assert.equal(run('w.delivery.reviewKind'),'implementation');
  assert.match(run("w.delivery.evidence.find(e=>e.id==='agent-log-k3k3k3k3').text"),/^Agent run k3k3k3k3 finished: success/);
  run(`w.delivery.reviewQuestion='Please check the copy'; w.delivery.agentQuestion=false; w.delivery.agentRun={key:'k4k4k4k4',repo:'a/b',branch:'x',status:'running',startedAt:new Date().toISOString()};`);
  run("applyAgentStatus(w,{found:true,status:'completed',conclusion:'success',boardStatus:'completed',pr:{url:'https://github.com/a/b/pull/4',number:4,branch:'x',sha:'s'}})");
  assert.equal(run('w.delivery.reviewQuestion'),'Please check the copy');
  // Legacy failure text from before the flag existed is also cleared.
  run(`w.delivery.reviewQuestion='The agent run failed. Check the run log.'; w.delivery.agentQuestion=undefined; w.delivery.agentRun={key:'k5k5k5k5',repo:'a/b',branch:'x',status:'running',startedAt:new Date().toISOString()};`);
  run("applyAgentStatus(w,{found:true,status:'completed',conclusion:'success',boardStatus:'completed',pr:{url:'https://github.com/a/b/pull/5',number:5,branch:'x',sha:'s'}})");
  assert.equal(run('w.delivery.reviewQuestion'),'');

  // Dry run: chosen in the confirmation, sent to the API, labelled on the card and evidence.
  runReply={status:202,body:{runKey:'dddddddd11112222',repo:'akidwai/target-repo',baseBranch:'main',branch:'hfh-agent/dddddddd11112222',mode:'dry_run',startedAt:new Date().toISOString()}};
  run(`openModal(); document.getElementById('f-title').value='Dry task'; document.getElementById('d-repo').value='https://github.com/akidwai/target-repo'; document.getElementById('d-reviewer').value=members[0].id; document.getElementById('d-criteria').value='c'; startAgentRun();`);
  run(`[...document.querySelectorAll('input[name="d-agent-mode"]')].forEach(r=>r.checked=r.value==='dry_run')`);
  await run('confirmAgentRun()');
  assert.equal(JSON.parse(requests.filter(r=>r.url==='/api/agent-run').at(-1).opts.body).mode,'dry_run');
  assert.match(msg(),/Dry run started/);
  const dry=()=>run("tasks.find(t=>t.title==='Dry task')");
  assert.equal(dry().delivery.agentRun.mode,'dry_run');
  assert.equal(dry().delivery.agentOwner,'','dry runs do not claim an AI agent owner');
  assert.match(doc.getElementById('board-view').innerHTML,/Dry run: Queued/);
  statusReply={found:true,status:'completed',conclusion:'success',runUrl:'https://github.com/akidwai/target-repo/actions/runs/10',boardStatus:'completed',pr:{url:'https://github.com/akidwai/target-repo/pull/13',number:13,branch:'hfh-agent/dddddddd11112222',sha:'beef',summary:'## Summary\nDry run'}};
  run('closeModal()');
  await run('pollAgentRuns(true)');
  assert.match(dry().delivery.evidence.find(e=>e.type==='pr').text,/dry run \(no AI\)/);
  assert.equal(dry().delivery.reviewStatus,'pending');

  // A new run clears the previous run's PR, branch and commit.
  run(`openModal('${id}')`);
  assert.equal(run(`tasks.find(t=>t.id==='${id}').delivery.prUrl`),'https://github.com/akidwai/target-repo/pull/12');
  runReply={status:202,body:{runKey:'eeeeeeee99998888',repo:'akidwai/target-repo',baseBranch:'main',branch:'hfh-agent/eeeeeeee99998888',mode:'claude',startedAt:new Date().toISOString()}};
  run(`(()=>{const t=tasks.find(t=>t.id==='${id}');t.status='testing';t.delivery.reviewStatus='draft';t.delivery.approval=null;})(); openModal('${id}'); startAgentRun();`);
  await run('confirmAgentRun()');
  const again=J(run(`tasks.find(t=>t.id==='${id}').delivery`));
  assert.equal(again.prUrl,'');
  assert.equal(again.commit,'');
  assert.equal(again.branch,'hfh-agent/eeeeeeee99998888');
  assert.equal(again.agentRun.key,'eeeeeeee99998888');
  assert.ok(again.evidence.some(e=>e.id==='agent-pr-abcdef0123456789'),'earlier evidence is kept as history');
  run('closeModal()');

  // Bad passphrase is forgotten so the user is asked again.
  runReply={status:401,body:{error:'Incorrect agent run passphrase.'}};
  run(`openModal(); document.getElementById('f-title').value='Second'; document.getElementById('d-repo').value='https://github.com/akidwai/target-repo'; document.getElementById('d-reviewer').value=members[0].id; document.getElementById('d-criteria').value='c';`);
  run('startAgentRun()');
  assert.match(confirmBox().innerHTML,/Using the saved passphrase/);
  await run('confirmAgentRun()');
  assert.equal(cache.has('emr-agent-pass'),false);
  assert.match(msg(),/passphrase was not accepted/);
  assert.equal(run("tasks.find(t=>t.title==='Second').delivery.agentRun"),null);

  console.log('Passed: run guard rails, dispatch payload, queued/running/completed transitions, PR + summary evidence, review inbox handoff, open-modal refresh, escaping, idempotent polling, timeout and no-change paths, and dry runs, clearing stale links on a new run, and passphrase reset, all without browser pop-ups.');
})().catch(e=>{console.error(e);process.exit(1);});
