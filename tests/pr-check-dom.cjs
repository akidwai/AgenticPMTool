// Pull request requirements check in the real board code. Run with NODE_PATH pointing to linkedom.
const {parseHTML} = require('linkedom');
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync('healthforcehub-pm.html','utf8');
const {window} = parseHTML(html);
window.HTMLElement.prototype.scrollIntoView=function(){};
const cache=new Map([['emr-tasks','[]'],['emr-members','[]'],['emr-projects','[]']]);
let reply={status:200,body:{found:false}};const requests=[];
const context=vm.createContext({document:window.document,window,navigator:{clipboard:{writeText:async()=>{}}},URL,console,setTimeout:()=>0,clearTimeout:()=>{},
  alert:()=>{},confirm:()=>true,location:{protocol:'https:',origin:'https://board.test',pathname:'/'},
  fetch:async url=>{requests.push(url);return {ok:reply.status<300,status:reply.status,json:async()=>reply.body};},
  localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)}});
vm.runInContext([...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n'),context);
const run=c=>vm.runInContext(c,context);
const J=v=>JSON.parse(JSON.stringify(v));

(async()=>{
  run(`globalThis.T={id:'mx9q2w6a4ht8n',title:'Fix "Sumbit" typo!',status:'inprogress',priority:'Low',projectId:'',module:'',assignee:'Alex Chen',blockedBy:[],comments:[],
    delivery:{...defaultDelivery(),repoUrl:'https://github.com/akidwai/AgenticPMTool',criteria:'Button says Submit',reviewer:members[0].id}};tasks.push(T);`);
  assert.equal(run('taskKey(T)'),'6A4HT8N');
  assert.equal(run('taskBranchName(T)'),'hfh/6A4HT8N-fix-sumbit-typo');
  assert.ok(J(run('prCheckCandidates().map(t=>t.id)')).includes('mx9q2w6a4ht8n'));

  // Polling: not found leaves the task alone; the request uses the repo and key.
  await run('pollPrChecks(true)');
  assert.match(requests.at(-1),/\/api\/pr-check\?repo=akidwai%2FAgenticPMTool&key=6A4HT8N/);
  assert.ok(run('T.delivery.prCheck')==null);

  // Found, check running.
  const pr={number:4,url:'https://github.com/akidwai/AgenticPMTool/pull/4',title:'Fix typo',state:'open',branch:'hfh/6A4HT8N-fix',sha:'abc1234def5678'};
  reply={status:200,body:{found:true,pr,check:{status:'in_progress',conclusion:null,url:'https://github.com/c/1'},report:''}};
  await run('pollPrChecks(true)');
  let d=J(run('T.delivery'));
  assert.equal(d.prUrl,pr.url); assert.equal(d.branch,pr.branch); assert.equal(d.commit,pr.sha);
  assert.equal(run('prCheckLabel(T.delivery.prCheck)'),'Running');
  assert.ok(d.evidence.some(e=>e.id==='pr-4'));
  assert.equal(run('validateWorkItem({...T,status:"done",delivery:{...T.delivery,evidence:[{}],reviewStatus:"approved",approval:{}}})'),"Done requires the pull request's requirements check to pass on its latest commit.");

  // Check fails: evidence records it, no review request.
  reply={status:200,body:{found:true,pr,check:{status:'completed',conclusion:'failure',url:'https://github.com/c/1'},report:'<!-- x -->## HFH requirements check: ❌ Changes needed'}};
  await run('pollPrChecks(true)');
  d=J(run('T.delivery'));
  assert.equal(run('prCheckLabel(T.delivery.prCheck)'),'Changes needed');
  assert.ok(d.evidence.some(e=>e.id==='pr-check-abc1234def56-failure'&&/needs changes/.test(e.text)&&!/<!--/.test(e.text)));
  assert.equal(d.reviewStatus,'draft');
  assert.match(run('renderBoard();document.getElementById("kanban-board").innerHTML'),/PR check: Changes needed/);

  // New commit passes: reviewer is asked, task moves to Testing.
  const pr2={...pr,sha:'fff0001112223'};
  reply={status:200,body:{found:true,pr:pr2,check:{status:'completed',conclusion:'success',url:'https://github.com/c/2'},report:'ok'}};
  await run('pollPrChecks(true)');
  d=J(run('T.delivery'));
  assert.equal(run('prCheckLabel(T.delivery.prCheck)'),'Passed');
  assert.equal(d.reviewStatus,'pending'); assert.equal(d.reviewKind,'implementation');
  assert.equal(run('T.status'),'testing');
  assert.equal(run('prCheckBlocksDone(T.delivery.prCheck)'),false);

  // Approved, then a new commit arrives: the approval is cleared and the check blocks Done again.
  run(`T.delivery.reviewStatus='approved';T.delivery.approval={name:'x'};`);
  reply={status:200,body:{found:true,pr:{...pr,sha:'9999999aaaaaa'},check:null,report:''}};
  await run('pollPrChecks(true)');
  d=J(run('T.delivery'));
  assert.equal(d.approval,null); assert.equal(d.reviewStatus,'draft');
  assert.equal(run('prCheckLabel(T.delivery.prCheck)'),'Waiting');
  assert.equal(run('prCheckBlocksDone(T.delivery.prCheck)'),true);

  // Closed pull requests stop polling and don't block; merged ones stop polling.
  assert.equal(run('prCheckBlocksDone({state:"closed"})'),false);
  run(`T.delivery.prCheck.state='merged'`);
  assert.ok(!J(run('prCheckCandidates().map(t=>t.id)')).includes('mx9q2w6a4ht8n'));

  // Escaping in the panel.
  run(`editId=T.id;T.delivery.prCheck={number:5,url:'javascript:alert(1)',state:'open',status:'completed',conclusion:'success',sha:'<b>x</b>',checkUrl:''};renderPrCheckPanel(T);`);
  const panel=window.document.getElementById('d-pr-check').innerHTML;
  assert.ok(!panel.includes('<b>x')&&!panel.includes('javascript:'));

  console.log('Passed: task keys and branch names, polling request, running/failed/passed states, evidence, review request, Done gate, approval cleared by new commits, closed/merged handling, card chip, escaping.');
})().catch(e=>{console.error(e);process.exit(1);});
