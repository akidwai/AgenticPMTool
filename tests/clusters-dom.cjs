// Similar tickets, recurring problems and linking a ticket to an existing task, in the real board code.
// Run with NODE_PATH pointing to a temporary linkedom installation.
const {parseHTML}=require('linkedom');const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('healthforcehub-pm.html','utf8');const {window}=parseHTML(html);
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{get(){return this.querySelector('option[selected]')?.value??this.querySelector('option')?.value??'';},set(v){this.querySelectorAll('option').forEach(o=>{if(o.value===v)o.setAttribute('selected','');else o.removeAttribute('selected');});},configurable:true});
const cache=new Map([['emr-tasks','[]'],['emr-members','[]'],['emr-projects','[]']]);
const ctx=vm.createContext({document:window.document,window,navigator:{clipboard:{writeText:async()=>{}}},URL,console,setTimeout:()=>{},clearTimeout:()=>{},alert:()=>{throw new Error('no alert');},confirm:()=>true,localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)}});
vm.runInContext([...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n'),ctx);
const run=c=>vm.runInContext(c,ctx),doc=window.document,J=v=>JSON.parse(JSON.stringify(v));
const add=t=>run(`(()=>{const t=normalizeTicketInput(${JSON.stringify(t)});rescoreTicket(t);saveTicket(t);return t.id;})()`);

const a=add({title:'Booking reminder text shows the wrong clinic hours',description:'The Saturday reminder text says the clinic closes at 5pm.',module:'Appointments',customer:'Clinic A',source:'cs-vela',externalId:'SUP-1'});
const b=add({title:'Reminder text has wrong Saturday clinic hours',description:'Patients get a reminder text saying we close at 5pm on Saturday.',module:'Appointments',customer:'Clinic B',source:'cs-vela',externalId:'SUP-2'});
const c=add({title:'Saturday reminder SMS shows wrong closing hours',description:'Reminder text says clinic closes 5pm Saturday, we close 7pm.',module:'Appointments',customer:'Clinic C',source:'cs-vela',externalId:'SUP-3'});
const d=add({title:'Export invoices to CSV fails',description:'The export button on the invoices page downloads an empty file.',module:'Billing',source:'cs-vela',externalId:'SUP-4'});
const e=add({title:'Patient chart reminder shows wrong patient name',description:'The chart note header shows another patient name in the reminder screen.',module:'Appointments',source:'email'});

// Similarity: the three reminder tickets match each other, the export one doesn't.
const simA=J(run(`similarTickets(tickets.find(t=>t.id==='${a}')).map(r=>[r.t.id,Math.round(r.sim*100)])`));
assert.ok(simA.some(([id])=>id===b)&&simA.some(([id])=>id===c),JSON.stringify(simA));
assert.ok(!simA.some(([id])=>id===d),'unrelated ticket not matched');
const clusters=J(run('ticketClusters().map(c=>({count:c.count,ids:c.ids,customers:c.customers}))'));
assert.equal(clusters[0].count>=3,true,JSON.stringify(clusters));
assert.ok([a,b,c].every(id=>clusters[0].ids.includes(id)));
assert.ok(!clusters.some(c=>c.ids.includes(d)));

// Recurring panel renders and filters the list to one group.
run("switchTab('tickets')");
assert.match(doc.getElementById('tickets-view').innerHTML,/Recurring problems/);
run('showTicketCluster(0)');
assert.match(doc.getElementById('ticket-list').innerHTML,/Showing \d+ similar tickets/);
assert.ok(!doc.getElementById('ticket-list').innerHTML.includes('Export invoices'));
run('ticketClusterView=null;renderTickets()');

// Route the first, then link the second to its task.
run(`currentUser='Alex Chen';routeTicket('${a}','human',{assignee:'Alex Chen',note:'fine'})`);
const taskId=run(`tickets.find(t=>t.id==='${a}').routing.taskId`);
assert.ok(taskId);
run("renderTickets()");
assert.match(doc.getElementById('ticket-list').innerHTML,/data-link-ticket="[^"]+" data-link-to="[^"]+"/,'link button offered');
assert.equal(run(`linkTicketToTask('${b}','${a}')`),'');
const tb=J(run(`tickets.find(t=>t.id==='${b}')`));
assert.equal(tb.status,'routed');assert.equal(tb.routing.taskId,taskId);assert.equal(tb.routing.linkedTo,a);
assert.ok(J(run(`tasks.find(t=>t.id==='${taskId}').delivery.linkedTickets`)).includes(b));
assert.equal(run(`tasks.filter(t=>t.delivery?.ticketId==='${b}').length`),0,'no second task created');
// Guards: already routed, done task, blocked ticket into an agent task.
assert.match(run(`linkTicketToTask('${b}','${a}')`),/awaiting a decision/);
run(`tasks.find(t=>t.id==='${taskId}').status='done'`);
assert.match(run(`linkTicketToTask('${c}','${a}')`),/already done/);
run(`tasks.find(t=>t.id==='${taskId}').status='inprogress';tickets.find(t=>t.id==='${a}').routing.decision='agent'`);
assert.match(run(`linkTicketToTask('${e}','${a}')`),/patient data/);
console.log('cluster tests passed');
