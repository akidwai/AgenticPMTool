// Per-project modules and Markdown task import, exercised through the real inline app code.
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
const context=vm.createContext({document:window.document,window,navigator:{clipboard:{writeText:async()=>{}}},URL,Blob:class{},console,setTimeout:()=>{},clearTimeout:()=>{},
  alert:()=>{},confirm:()=>true,localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)}});
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n');
vm.runInContext(scripts,context);
const run=code=>vm.runInContext(code,context);
const doc=window.document;
const J=v=>JSON.parse(JSON.stringify(v));

// ---------- Modules ----------
// Existing projects derive modules from the modules their tasks already use.
const emr=run("projects.find(p=>p.name==='EMR Core Platform')");
const emrMods=J(run(`projectModules(projects.find(p=>p.id==='${emr.id}'))`));
assert.ok(emrMods.length>0,'derived from tasks');
run("switchTab('projects')");
assert.match(doc.getElementById('projects-grid').innerHTML,/Edit modules/);
assert.match(doc.getElementById('projects-grid').innerHTML,/class="module-chip"/);

// Edit: rename one module, remove one, add one.
run(`openProjectModal('${emr.id}','modules')`);
const rows=()=>doc.querySelectorAll('#p-modules .module-row-edit');
assert.equal(rows().length,emrMods.length);
const [first,second]=emrMods;
const firstCount=run(`tasks.filter(t=>t.projectId==='${emr.id}'&&t.module===${JSON.stringify(first)}).length`);
const secondCount=run(`tasks.filter(t=>t.projectId==='${emr.id}'&&t.module===${JSON.stringify(second)}).length`);
run(`moduleBuffer[0].name='Renamed Module'; removeModuleRow(1); document.getElementById('p-module-new').value='Brand New'; addModuleRow();`);
assert.match(doc.getElementById('p-modules').innerHTML,/will be set to No module|Will be removed/);
// Duplicate and empty names are refused inline.
run("moduleBuffer.push({orig:null,name:'renamed module',removed:false}); saveProject();");
assert.match(doc.getElementById('p-module-error').textContent,/same name/);
run("moduleBuffer.pop(); moduleBuffer.push({orig:null,name:'  ',removed:false}); saveProject();");
assert.match(doc.getElementById('p-module-error').textContent,/cannot be empty/);
run("moduleBuffer.pop(); saveProject();");
const saved=J(run(`projects.find(p=>p.id==='${emr.id}').modules`));
assert.ok(saved.includes('Renamed Module')&&saved.includes('Brand New')&&!saved.includes(first)&&!saved.includes(second));
assert.equal(run(`tasks.filter(t=>t.projectId==='${emr.id}'&&t.module==='Renamed Module').length`),firstCount,'rename carried to tasks');
assert.equal(run(`tasks.filter(t=>t.projectId==='${emr.id}'&&t.module===${JSON.stringify(second)}).length`),0,'removed module cleared from tasks');
assert.ok(secondCount>=0);
assert.ok(JSON.parse(cache.get('emr-project-modules'))[emr.id].includes('Brand New'),'kept on device');
assert.ok(JSON.parse(cache.get('emr-projects')).find(p=>p.id===emr.id).modules.includes('Brand New'));

// Task modal module list follows the chosen project.
run(`openModal(); document.getElementById('f-project').value='${emr.id}'; populateModuleSelect('');`);
const opts=()=>[...doc.querySelectorAll('#f-module option')].map(o=>o.value);
assert.deepEqual(opts().slice(1),saved);
const other=run(`projects.find(p=>p.id!=='${emr.id}').id`);
run(`document.getElementById('f-project').value='${other}'; populateModuleSelect('');`);
assert.ok(!opts().includes('Brand New'));
run(`document.getElementById('f-title').value='Module test'; document.getElementById('f-project').value='${emr.id}'; populateModuleSelect('Brand New'); saveTask();`);
assert.equal(run("tasks.at(-1).module"),'Brand New');
// A task keeps a module that is no longer in its project's list, labelled as such.
run(`tasks.at(-1).module='Legacy Thing'; openModal(tasks.at(-1).id);`);
assert.match(doc.getElementById('f-module').innerHTML,/Legacy Thing \(not in project\)/);
run('closeModal()');

// Filter shows the active project's modules only.
run(`setActiveProject('${emr.id}')`);
const filt=[...doc.querySelectorAll('#filter-module option')].map(o=>o.value);
assert.deepEqual(filt.slice(1),saved);
run("setActiveProject('')");

// Cloud mapping: modules only sent once the column exists.
assert.equal('modules' in run(`toDbProject(projects[0])`),false);
run('projectModulesCloudReady=true');
assert.deepEqual(J(run(`toDbProject(projects.find(p=>p.id==='${emr.id}'))`).modules),saved);
assert.deepEqual(J(run("fromDbProject({id:'x',name:'X',modules:['A','a',' B ']})").modules),['A','B']);
assert.equal(run("fromDbProject({id:'x',name:'X'}).modules"),undefined);
run('projectModulesCloudReady=false');

// ---------- Markdown import ----------
const parsed=J(run('parseTaskMarkdown(TASK_MD_TEMPLATE)'));
assert.equal(parsed.items.length,4);
const [q1,q2,ledger,balance]=parsed.items;
assert.equal(q1.title,'Quick task with just a title');
assert.equal(q2.title,'Quick task with options');
assert.deepEqual(q2.fields,{priority:'High',assignee:'Asif Kidwai',points:'3',due:'2026-12-15'});
assert.equal(ledger.title,'Points ledger table');
assert.equal(ledger.project,'LoyaltyFlow App');
assert.equal(ledger.module,'Rewards Engine');
assert.deepEqual(ledger.criteria,['Every earn and burn event is stored','Balance view sums the ledger correctly']);
assert.match(ledger.desc.join(' '),/becomes its description/);
assert.equal(balance.module,'Member App');

const md=`# Sprint backlog notes
Some intro text.

# Project: EMR Core Platform
## Module: Brand New
- [ ] Brand new task !p1 @alex 5pts due:2026-13-40
- [x] Already finished thing
### Module test
### Story without project problems
- Type: Story
- Status: Doing
- Priority: whatever
- Points: lots
- Assignee: Nobody Real
- Description:
  - first line
  - second line
- Objective: Make it work

# Project: Brand New Client
## Onboarding
- Kickoff call @Maria
`;
run(`globalThis.plan=planTaskImport(parseTaskMarkdown(${JSON.stringify(md)}),{defaultProjectId:'',skipDuplicates:true})`);
const plan=J(run('plan'));
assert.equal(plan.warnings.length,1,'intro text reported, # title ignored');
const byTitle=t=>plan.rows.find(r=>r.title===t);
const bt=byTitle('Brand new task');
assert.equal(bt.priority,'High');
assert.equal(bt.storyPoints,5);
assert.equal(bt.due,'');
assert.ok(bt.warnings.some(w=>/Due date/.test(w)));
assert.equal(bt.assignee,run("members.filter(m=>m.name.toLowerCase().split(' ')[0]==='alex').length===1?members.find(m=>m.name.toLowerCase().startsWith('alex')).name:''"));
const fin=byTitle('Already finished thing');
assert.equal(fin.status,'testing');
assert.ok(fin.warnings.some(w=>/Done needs reviewer/.test(w)));
assert.equal(byTitle('Module test').duplicate,true);
assert.equal(byTitle('Module test').skip,true);
const story=byTitle('Story without project problems');
assert.equal(story.type,'story');
assert.equal(story.status,'inprogress');
assert.equal(story.priority,'Medium');
assert.equal(story.storyPoints,0);
assert.equal(story.assignee,'');
assert.equal(story.desc,'first line\nsecond line');
assert.equal(story.objective,'Make it work');
assert.equal(story.warnings.length,3);
const kick=byTitle('Kickoff call');
assert.equal(kick.projectName,'Brand New Client');
assert.equal(kick.isNewProject,true);
assert.equal(kick.module,'Onboarding');
assert.deepEqual(plan.newProjects,['Brand New Client']);
assert.deepEqual(plan.newModules,[{projectName:'Brand New Client',names:['Onboarding']}]);

// Preview UI renders the plan and the import button count.
run(`openImportModal(); importText=${JSON.stringify(md)}; importFileName='backlog.md'; refreshImportPreview();`);
assert.match(doc.getElementById('import-preview').innerHTML,/<strong>4<\/strong> task\(s\) ready to import from backlog\.md/);
assert.match(doc.getElementById('import-preview').innerHTML,/1 line\(s\) ignored/);
assert.equal(doc.getElementById('import-go').textContent,'Import 4 tasks');
assert.equal(doc.getElementById('import-go').disabled,false);
const before=run('tasks.length'),projBefore=run('projects.length');
run('runImport()');
assert.equal(run('tasks.length'),before+4);
assert.equal(run('projects.length'),projBefore+1);
const client=run("projects.find(p=>p.name==='Brand New Client')");
assert.deepEqual(J(client.modules),['Onboarding']);
assert.equal(run(`tasks.find(t=>t.title==='Kickoff call').projectId`),client.id);
assert.equal(run(`tasks.find(t=>t.title==='Story without project problems').delivery.type`),'story');
assert.match(cache.get('emr-tasks'),/Kickoff call/);
assert.match(doc.getElementById('import-preview').innerHTML,/Imported 4 task\(s\)/);
assert.equal(doc.getElementById('import-go').disabled,true);
// Re-importing the same file skips everything as duplicates.
run(`globalThis.plan2=planTaskImport(parseTaskMarkdown(${JSON.stringify(md)}),{skipDuplicates:true})`);
assert.equal(run('plan2.rows.filter(r=>!r.skip).length'),0);
// Escaping: titles with HTML are shown as text in the preview.
run(`importText='- <img src=x onerror=alert(1)>'; refreshImportPreview();`);
assert.ok(!doc.getElementById('import-preview').innerHTML.includes('<img'));
// Default project applies to headless tasks.
run(`globalThis.plan3=planTaskImport(parseTaskMarkdown('- Loose task'),{defaultProjectId:'${client.id}'})`);
assert.equal(run('plan3.rows[0].projectId'),client.id);

console.log('Passed: module derivation, project card chips, add/rename/remove with task updates, validation, device persistence, task-form and filter lists, cloud mapping, Markdown parsing (headings, quick bullets, fields, criteria), import plan warnings, duplicates, new projects/modules, preview UI, import, escaping and default project.');
