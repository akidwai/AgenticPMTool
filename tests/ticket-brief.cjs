// Ticket-to-brief assistant: /api/ticket-brief (mocked Supabase and Anthropic) and the board's draft,
// save and routing flow. Run with NODE_PATH pointing to a temporary linkedom installation.
const assert=require('node:assert/strict');const fs=require('node:fs'),vm=require('node:vm');
const api=require('../api/ticket-brief');
function mockRes(){return {statusCode:0,headers:{},body:'',setHeader(k,v){this.headers[k]=v;},end(b){this.body=b;},json(){return JSON.parse(this.body);}};}
async function call(h,req){const r=mockRes();await h(req,r);return r;}
const SB='https://kzyjrooaehubmkrfvpob.supabase.co';
function mock({user='asif@cmbsolutionsinc.com',team=true,claude}={}){
  const calls=[];const f=async(url,opts={})=>{calls.push({url,opts});
    const j=(status,data)=>({ok:status<300,status,json:async()=>data,text:async()=>JSON.stringify(data)});
    if(url===SB+'/auth/v1/user')return opts.headers.Authorization==='Bearer good'?j(200,{email:user}):j(401,{msg:'bad jwt'});
    if(url.startsWith(SB+'/rest/v1/pm_team'))return j(200,team?[{email:user}]:[]);
    if(url==='https://api.anthropic.com/v1/messages')return claude?claude(opts):j(500,{error:{message:'boom'}});
    return j(404,{});};f.calls=calls;return f;}
const env={SUPABASE_SERVICE_ROLE_KEY:'sb_secret_x',ANTHROPIC_API_KEY:'sk-ant-test'};
const ticket={title:'Reminder text shows wrong hours',description:'Saturday reminder says we close at 5pm.',expected:'7pm',actual:'5pm'};
const good=()=>({ok:true,status:200,json:async()=>({content:[{type:'text',text:'Here: {"objective":"Show the saved Saturday hours in reminder texts","criteria":["Saturday reminders say 7pm","Other days unchanged"],"files":[],"constraints":"No patient data in logs","questions":["Which clinics are affected?"]}'}]})});

(async()=>{
  let f=mock({claude:good}),r;
  r=await call(api.create(env,f),{method:'GET',headers:{}});assert.equal(r.statusCode,405);
  r=await call(api.create(env,f),{method:'POST',headers:{},body:{ticket}});assert.equal(r.statusCode,401,'needs sign-in');
  r=await call(api.create(env,f),{method:'POST',headers:{authorization:'Bearer nope'},body:{ticket}});assert.equal(r.statusCode,401);
  r=await call(api.create(env,mock({team:false,claude:good})),{method:'POST',headers:{authorization:'Bearer good'},body:{ticket}});assert.equal(r.statusCode,403,'team only');
  r=await call(api.create(env,f),{method:'POST',headers:{authorization:'Bearer good'},body:{ticket:{title:''}}});assert.equal(r.statusCode,400);
  r=await call(api.create(env,f),{method:'POST',headers:{authorization:'Bearer good'},body:{ticket:{...ticket,description:'Patient DOB is shown on the page'}}});assert.equal(r.statusCode,422,'patient details never sent');
  assert.ok(!f.calls.some(c=>c.url.includes('anthropic')),'no call to Claude so far');
  r=await call(api.create({SUPABASE_SERVICE_ROLE_KEY:'x'},f),{method:'POST',headers:{authorization:'Bearer good'},body:{ticket}});assert.equal(r.statusCode,503);assert.equal(r.json().fallback,true);
  r=await call(api.create(env,f),{method:'POST',headers:{authorization:'Bearer good'},body:{ticket}});
  assert.equal(r.statusCode,200);assert.equal(r.json().source,'claude');assert.equal(r.json().draft.criteria.length,2);assert.equal(r.json().draft.questions[0],'Which clinics are affected?');
  const sent=JSON.parse(f.calls.find(c=>c.url.includes('anthropic')).opts.body);
  assert.equal(sent.model,'claude-sonnet-5-6');assert.match(sent.messages[0].content,/## expected\n7pm/);assert.equal(f.calls.find(c=>c.url.includes('anthropic')).opts.headers['x-api-key'],'sk-ant-test');
  r=await call(api.create({...env,TICKET_BRIEF_MODEL:'claude-haiku-5-5'},mock({claude:good})),{method:'POST',headers:{authorization:'Bearer good'},body:{ticket}});assert.equal(r.json().model,'claude-haiku-5-5');
  r=await call(api.create(env,mock()),{method:'POST',headers:{authorization:'Bearer good'},body:{ticket}});assert.equal(r.statusCode,502);assert.equal(r.json().fallback,true);
  assert.equal(api.parseDraft('no json'),null);assert.equal(api.parseDraft('{"objective":""}'),null);

  // ---- Board ----
  const {parseHTML}=require('linkedom');const html=fs.readFileSync('healthforcehub-pm.html','utf8');const {window}=parseHTML(html);
  Object.defineProperty(window.HTMLSelectElement.prototype,'value',{get(){return this.querySelector('option[selected]')?.value??this.querySelector('option')?.value??'';},set(v){this.querySelectorAll('option').forEach(o=>{if(o.value===v)o.setAttribute('selected','');else o.removeAttribute('selected');});},configurable:true});
  const cache=new Map([['emr-tasks','[]'],['emr-members','[]'],['emr-projects','[]']]);let reply=null;const reqs=[];
  const ctx=vm.createContext({document:window.document,window,navigator:{clipboard:{writeText:async()=>{}}},URL,console,location:{protocol:'https:'},
    fetch:async(u,o)=>{reqs.push({u,o});return {ok:reply.status<300,status:reply.status,json:async()=>reply.body};},setTimeout:()=>{},clearTimeout:()=>{},alert:()=>{},confirm:()=>true,localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)}});
  vm.runInContext([...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n'),ctx);
  const run=c=>vm.runInContext(c,ctx),doc=window.document,J=v=>JSON.parse(JSON.stringify(v));
  const add=t=>run(`(()=>{const t=normalizeTicketInput(${JSON.stringify(t)});rescoreTicket(t);saveTicket(t);return t.id;})()`);
  const id=add({...ticket,module:'Appointments'});
  // Claude answers.
  reply={status:200,body:{source:'claude',draft:{objective:'Show saved hours',criteria:['Saturday says 7pm','Other days unchanged'],files:['src/reminders.ts'],constraints:'No PHI',questions:['Which clinics?']}}};
  await run(`openBriefAssistant('${id}')`);
  assert.equal(doc.getElementById('br-objective').value,'Show saved hours');
  assert.match(doc.getElementById('br-source').textContent,/Drafted by Claude/);
  doc.getElementById('br-criteria').value='Saturday says 7pm\nSunday says 6pm\n';
  run('saveBrief()');
  const b=J(run(`tickets.find(t=>t.id==='${id}').brief`));
  assert.deepEqual(b.criteria,['Saturday says 7pm','Sunday says 6pm']);assert.equal(b.source,'claude');
  run("switchTab('tickets')");assert.match(doc.getElementById('ticket-list').innerHTML,/Brief ready · 1 question for the reporter/);
  // Routing uses the brief.
  run(`currentUser='Alex Chen';routeTicket('${id}','human',{assignee:'Alex Chen',note:'ok'})`);
  const task=J(run(`tasks.find(t=>t.id===tickets.find(x=>x.id==='${id}').routing.taskId)`));
  assert.equal(task.delivery.objective,'Show saved hours');assert.equal(task.delivery.criteria,'Saturday says 7pm\nSunday says 6pm');assert.equal(task.delivery.files,'src/reminders.ts');assert.equal(task.delivery.constraints,'No PHI');
  // Not configured: falls back to the ticket's own text, with a note.
  const id2=add({title:'Export fails',description:'Export button does nothing'});
  reply={status:503,body:{error:'The brief assistant needs ANTHROPIC_API_KEY in Vercel.',fallback:true}};
  await run(`openBriefAssistant('${id2}')`);
  assert.match(doc.getElementById('br-note').textContent,/ANTHROPIC_API_KEY/);
  assert.match(doc.getElementById('br-questions').value,/What exact steps/);
  assert.match(doc.getElementById('br-objective').value,/Fix: Export fails/);
  // Patient-data tickets: button disabled, nothing sent.
  const n=reqs.length;const id3=add({title:'Chart note shows another patient',description:'The chart note header shows the wrong patient.'});
  assert.equal(run(`briefBlocked(tickets.find(t=>t.id==='${id3}'))`),true);
  await run(`openBriefAssistant('${id3}')`);assert.equal(reqs.length,n,'nothing sent for patient-data tickets');
  run("renderTickets()");assert.match(doc.getElementById('ticket-list').innerHTML,/Patient-data tickets are briefed by hand/);
  console.log('ticket brief tests passed');
})().catch(e=>{console.error(e);process.exit(1);});
