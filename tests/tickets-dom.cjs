// Support tickets in the real board code: scoring, email and Markdown intake, routing, settings and UI.
// Run with NODE_PATH pointing to a temporary linkedom installation (same as delivery-dom.cjs).
const {parseHTML} = require('linkedom');
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync('healthforcehub-pm.html','utf8');
const {window} = parseHTML(html);
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{
  get(){return this.querySelector('option[selected]')?.value ?? this.querySelector('option')?.value ?? '';},
  set(value){this.querySelectorAll('option').forEach(o=>{if(o.value===value)o.setAttribute('selected','');else o.removeAttribute('selected');});},
  configurable:true
});
window.HTMLElement.prototype.scrollIntoView=function(){};
const cache=new Map([['emr-tasks','[]'],['emr-members','[]'],['emr-projects','[]']]);
const context=vm.createContext({document:window.document,window,navigator:{clipboard:{writeText:async()=>{}}},URL,console,setTimeout:()=>{},clearTimeout:()=>{},
  alert:()=>{throw new Error('alert() must not be used by tickets');},confirm:()=>true,localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)}});
vm.runInContext([...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n'),context);
const run=code=>vm.runInContext(code,context);
const doc=window.document;
const J=v=>JSON.parse(JSON.stringify(v));
const add=t=>run(`(()=>{const t=normalizeTicketInput(${JSON.stringify(t)});rescoreTicket(t);saveTicket(t);return t.id;})()`);
const score=t=>J(run(`(()=>{const t=normalizeTicketInput(${JSON.stringify(t)});return scoreTicket(t,ticketSettings,{modules:ticketModules(t)});})()`));

// ---------- Scoring ----------
const typo=score({title:'Typo on the intake form submit button',description:'The submit button on the intake form says "Sumbit". It should say "Submit".',priority:'Low',module:'Patient Registration'});
assert.equal(typo.recommendation,'agent',JSON.stringify(typo));
assert.ok(typo.reasons.some(r=>r.id==='small')&&typo.reasons.some(r=>r.id==='pinpoint'));
const md=J(run('parseTicketMarkdown(TICKET_MD_TEMPLATE)'));
assert.equal(md.items.length,2);
const tz=md.items[0];
assert.equal(tz.title,'Booking page shows the wrong time zone');
assert.deepEqual(tz.reporter,{name:'Jane Doe',email:'jane@example-clinic.com'});
assert.equal(tz.externalId,'4821');
assert.match(tz.steps,/America\/Phoenix/);
assert.match(tz.criteria,/unit test/);
assert.match(tz.description,/Arizona/);
const tzScore=score(tz);
assert.equal(tzScore.value,100);
assert.equal(tzScore.recommendation,'agent');
const vague=score({title:'It is broken',description:'Please fix asap'});
assert.equal(vague.recommendation,'human');
assert.ok(vague.reasons.some(r=>r.id==='vague'));
const phi=score({title:'Typo in patient record header',description:'On the patient record page the DOB label says "Date of brith".',module:'Patient Registration'});
assert.deepEqual(phi.blocked,['phi']);
assert.equal(phi.recommendation,'human','PHI always goes to a human, even with a high score');
assert.ok(phi.value>=70);
assert.deepEqual(score({title:'Login button colour wrong',description:'On the login page the button colour is off.'}).blocked,['security']);
assert.equal(score({title:'Philadelphia clinic logo',description:'Replace the logo icon on the header for the Philadelphia clinic page.'}).blocked.length,0,'"phi" must not match inside other words');
const big=score({title:'New feature: refund flow for deposits',description:'We need a new feature to refund Stripe deposits from the billing screen. Steps to reproduce: n/a',priority:'Critical'});
assert.equal(big.recommendation,'human');
for(const id of ['large','billing','critical'])assert.ok(big.reasons.some(r=>r.id===id),id);

// ---------- Email ----------
const eml=`Message-ID: <abc123@mail.example.com>
From: "Jane Doe" <jane@example-clinic.com>
To: support@prosper.test
Subject: RE: Fwd: Typo on intake form
Date: Fri, 27 Nov 2026 14:05:00 -0500
MIME-Version: 1.0
Content-Type: multipart/alternative; boundary="b1"

--b1
Content-Type: text/plain; charset=utf-8
Content-Transfer-Encoding: quoted-printable

Hi team,=0A
The submit button on the intake form says "Sumbit".=
 It should say "Submit".

Thanks,
Jane

On Thu, Nov 26, 2026 at 9:00 AM Support wrote:
> previous message
--b1
Content-Type: text/html; charset=utf-8

<p>html version</p>
--b1--
`;
const e=J(run(`parseEmailToTicket(${JSON.stringify(eml)})`));
assert.equal(e.title,'Typo on intake form');
assert.deepEqual(e.reporter,{name:'Jane Doe',email:'jane@example-clinic.com'});
assert.equal(e.externalId,'abc123@mail.example.com');
assert.equal(e.receivedAt,'2026-11-27T19:05:00.000Z');
assert.match(e.description,/says "Sumbit". It should say "Submit"/);
assert.ok(!e.description.includes('previous message'),'quoted reply removed');
assert.ok(!e.description.includes('html version'),'plain part preferred');
const pasted=J(run(`parseEmailToTicket('Booking page is slow for everyone today, urgent')`));
assert.equal(pasted.title,'Booking page is slow for everyone today, urgent');
assert.equal(pasted.source,'email');

// ---------- Routing ----------
run("switchTab('tickets')");
assert.equal(doc.getElementById('tickets-view').style.display,'block');
const typoId=add({title:'Typo on the intake form submit button',description:'The submit button on the intake form says "Sumbit". It should say "Submit".',priority:'Low',module:'Patient Registration',repoUrl:'https://github.com/prosper-health/emr',source:'email'});
const phiId=add({title:'Typo in patient record header',description:'On the patient record page the DOB label says "Date of brith".',module:'Patient Registration'});
run('renderAll()');
const view=()=>doc.getElementById('tickets-view').innerHTML;
assert.match(view(),/Recommended: Dev Agent/);
assert.match(view(),/Human Developer: blocked/);
assert.match(doc.getElementById('ticket-count').textContent,/\(2\)/);
const reviewer=run('members[0].id'),dev=run('members[1].name');
assert.match(run(`routeTicket('${typoId}','agent',{})`),/reviewer/);
assert.match(run(`routeTicket('${typoId}','human',{assignee:'${dev}'})`),/overriding/,'override needs a note');
assert.match(run(`routeTicket('${phiId}','agent',{reviewer:'${reviewer}',note:'trust me'})`),/must go to a Human Developer/);
assert.equal(run(`routeTicket('${typoId}','agent',{reviewer:'${reviewer}'})`),'');
const task=J(run(`tasks.find(t=>t.delivery.ticketId==='${typoId}')`));
assert.equal(task.status,'ready');
assert.equal(task.delivery.route,'agent');
assert.equal(task.delivery.reviewer,reviewer);
assert.equal(task.delivery.repoUrl,'https://github.com/prosper-health/emr');
assert.equal(task.delivery.agentOwner,'Claude Code (GitHub Actions)');
assert.match(task.desc,/From support ticket/);
const routed=J(run(`tickets.find(t=>t.id==='${typoId}')`));
assert.equal(routed.status,'routed');
assert.equal(routed.routing.taskId,task.id);
assert.equal(routed.routing.overridden,false);
assert.match(run(`routeTicket('${typoId}','agent',{reviewer:'${reviewer}'})`),/already been routed/);
run("switchTab('board')");
assert.match(doc.getElementById('board-view').innerHTML,/Agent queue/);
assert.match(doc.getElementById('board-view').innerHTML,/>Ticket</);
// Human route with an override note on a different ticket
const vagueId=add({title:'Booking widget redesign for spring',description:'New feature: redesign the booking widget with the new brand. Steps to reproduce: none.'});
assert.equal(run(`routeTicket('${vagueId}','human',{assignee:'${dev}'})`),'');
assert.equal(run(`tasks.find(t=>t.delivery.ticketId==='${vagueId}').assignee`),dev);
// Dismiss needs a note; reopen returns it to the queue.
const dupId=add({title:'Old question',description:'How do I reset my password? Answered by support.'});
assert.match(run(`dismissTicket('${dupId}','')`),/note/);
assert.equal(run(`dismissTicket('${dupId}','Answered by support')`),'');
run(`reopenTicket('${dupId}')`);
assert.equal(run(`tickets.find(t=>t.id==='${dupId}').status`),'scored');
assert.match(cache.get('emr-tickets'),/Typo on the intake form/);

// UI routing through the buttons
run("switchTab('tickets');ticketFilter='open';renderTickets()");
assert.ok(doc.querySelector(`[data-route="human"][data-ticket="${phiId}"]`));
doc.getElementById('tk-assignee-'+phiId).value=dev;
doc.querySelector(`[data-route="human"][data-ticket="${phiId}"]`).onclick();
assert.equal(run(`tickets.find(t=>t.id==='${phiId}').status`),'routed');
// "reset my password" is a security blocker: the agent button is disabled, and routing refuses it anyway.
assert.equal(doc.querySelector(`[data-route="agent"][data-ticket="${dupId}"]`).hasAttribute('disabled'),true);
doc.querySelector(`[data-route="agent"][data-ticket="${dupId}"]`).onclick();
assert.match(doc.getElementById('tk-msg-'+dupId).textContent,/reviewer|Human Developer/);

// ---------- Editor with live score, email intake ----------
run(`openTicketEmail(); document.getElementById('tke-raw').value=${JSON.stringify(eml)}; useTicketEmail();`);
assert.equal(doc.getElementById('ticket-overlay').classList.contains('open'),true);
assert.equal(doc.getElementById('tk-title').value,'Typo on intake form');
assert.equal(doc.getElementById('tk-source').value,'email');
assert.match(doc.getElementById('tk-live').innerHTML,/\/ 100/);
run("saveTicketEditor()");
const fromEmail=J(run("tickets.find(t=>t.title==='Typo on intake form')"));
assert.equal(fromEmail.reporter.email,'jane@example-clinic.com');
assert.ok(fromEmail.score);
run("openTicketEditor(); document.getElementById('tk-title').value=''; saveTicketEditor();");
assert.match(doc.getElementById('tk-error').textContent,/title/);
run("closeTicketEditor()");

// ---------- Markdown import ----------
run(`openTicketImport(); previewTicketImport(TICKET_MD_TEMPLATE,'tickets.md');`);
// The template's typo ticket matches one added above, so it is skipped as a duplicate.
assert.match(doc.getElementById('tki-preview').innerHTML,/<strong>1<\/strong> ticket\(s\) ready from tickets\.md · 1 skipped/);
assert.equal(doc.getElementById('tki-go').textContent,'Import 1 ticket');
const before=run('tickets.length');
run('runTicketImport()');
assert.equal(run('tickets.length'),before+1);
run(`openTicketImport(); previewTicketImport(TICKET_MD_TEMPLATE,'again.md');`);
assert.match(doc.getElementById('tki-preview').innerHTML,/<strong>0<\/strong> ticket\(s\) ready/,'re-import skips duplicates');
run(`previewTicketImport('# Ticket: <img src=x onerror=alert(1)>','x.md')`);
assert.ok(!doc.getElementById('tki-preview').innerHTML.includes('<img'));
run("document.getElementById('ticket-import-overlay').classList.remove('open')");

// ---------- Settings ----------
run('openTicketSettings()');
doc.getElementById('tks-threshold').value='101';
run('saveTicketSettingsForm()');
assert.match(doc.getElementById('tks-error').textContent,/between 0 and 100/);
doc.getElementById('tks-threshold').value='95';
run('saveTicketSettingsForm()');
assert.equal(run('ticketSettings.threshold'),95);
assert.equal(JSON.parse(cache.get('emr-ticket-settings')).threshold,95);
const tzTicket=J(run("tickets.find(t=>t.title==='Booking page shows the wrong time zone')"));
assert.equal(tzTicket.score.threshold,95,'open tickets rescored with new settings');
assert.equal(J(run(`tickets.find(t=>t.id==='${typoId}')`)).score.threshold,70,'routed tickets keep the score they were decided on');

// ---------- Escaping ----------
add({title:'<script>bad()</script>',description:'<img src=x onerror=1> on the settings page'});
run("ticketFilter='all';renderTickets()");
assert.ok(!view().includes('<script>bad'));
assert.ok(!view().includes('<img src=x'));

// ---------- API-created ticket gets scored on load ----------
run(`tickets.push({id:'t-api1',source:'zendesk',externalId:'77',title:'Broken link in footer',description:'The privacy policy link in the footer on the booking page returns 404.',status:'new',score:null,routing:null,priority:'Low',reporter:{},tags:[],receivedAt:new Date().toISOString(),externalScore:{value:88,recommendation:'agent',by:'its'}})`);
assert.equal(run('scorePendingTickets()'),1);
assert.equal(run("tickets.find(t=>t.id==='t-api1').status"),'scored');
run("ticketFilter='open';renderTickets()");
assert.match(view(),/its score: 88 \(Dev Agent\)/);

console.log('Passed: scoring signals, blockers and word boundaries, template parsing, email parsing (headers, MIME, quoted-printable, replies), recommendation display, routing rules (reviewer, override note, blocked), work item creation and Kanban chips, dismiss/reopen, button routing, email-to-editor, Markdown import with duplicate skipping, settings validation and rescoring, escaping, and scoring of API tickets.');
