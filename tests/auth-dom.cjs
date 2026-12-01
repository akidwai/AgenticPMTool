// Team sign-in gate in the real board code, with a fake Supabase client.
// Run with NODE_PATH pointing to a temporary linkedom installation (same as delivery-dom.cjs).
const {parseHTML} = require('linkedom');
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync('healthforcehub-pm.html','utf8');
const tick=()=>new Promise(r=>setImmediate(r));

function fakeSupabase(opts){
  const calls=[];
  // Chainable, awaitable query: any method returns the query; awaiting it gives empty data.
  const query=()=>{const q=new Proxy({},{get:(_,k)=>k==='then'?(res=>res({data:[],error:null})):(()=>q)});return q;};
  const client={
    auth:{
      getSession:async()=>({data:{session:opts.session||null}}),
      onAuthStateChange:cb=>{client._onAuth=cb;return {data:{subscription:{unsubscribe(){}}}};},
      signInWithOtp:async a=>{calls.push(['otp',a]);return {error:opts.otpError||null};},
      verifyOtp:async a=>{calls.push(['verify',a]);return opts.verifyError?{data:null,error:opts.verifyError}:{data:{session:{user:{email:a.email}}},error:null};},
      signOut:async()=>{calls.push(['signOut']);return {error:null};}
    },
    rpc:async name=>{calls.push(['rpc',name]);return opts.rpc;},
    from:table=>{calls.push(['from',table]);return query();},
    channel:()=>{const c={on:()=>c,subscribe:()=>c};return c;}
  };
  return {createClient:()=>client,client,calls};
}
async function boot(opts){
  const {window}=parseHTML(html);
  window.HTMLElement.prototype.scrollIntoView=function(){};
  const cache=new Map([['emr-tasks','[]'],['emr-members','[]'],['emr-projects','[]'],['emr-user','Someone'],['other-key','keep']]);
  const fake=fakeSupabase(opts);let reloaded=false;
  const localStorage={getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,String(v)),removeItem:k=>cache.delete(k)};
  const ls=new Proxy(localStorage,{ownKeys:()=>[...cache.keys()],getOwnPropertyDescriptor:(t,k)=>cache.has(k)?{enumerable:true,configurable:true,value:cache.get(k)}:Reflect.getOwnPropertyDescriptor(t,k)});
  const context=vm.createContext({document:window.document,window,navigator:{clipboard:{writeText:async()=>{}}},URL,console,setTimeout:()=>0,clearTimeout:()=>{},setInterval:()=>0,
    alert:()=>{},confirm:()=>true,localStorage:ls,supabase:fake,location:{origin:'https://board.test',pathname:'/',protocol:'https:',reload:()=>{reloaded=true;}}});
  vm.runInContext([...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n'),context);
  for(let i=0;i<10;i++)await tick();
  return {doc:window.document,run:c=>vm.runInContext(c,context),fake,cache,reloaded:()=>reloaded};
}
const submit=async(doc,id)=>{await doc.getElementById(id).onsubmit({preventDefault(){}});for(let i=0;i<10;i++)await tick();};

(async()=>{
  // 1. No session: the board is hidden behind the sign-in screen and no data is loaded.
  let b=await boot({rpc:{data:{email:'james@clinic.test',name:'James Wright',role:'member'},error:null}});
  assert.ok(b.doc.getElementById('auth-gate'),'sign-in screen shown');
  assert.ok(b.doc.getElementById('auth-email'));
  assert.ok(!b.fake.calls.some(c=>c[0]==='from'),'no board data requested before sign-in');
  b.doc.getElementById('auth-email').value='not-an-email';
  await submit(b.doc,'auth-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/valid email/);
  b.doc.getElementById('auth-email').value='  James@Clinic.test ';
  await submit(b.doc,'auth-form');
  const otp=b.fake.calls.find(c=>c[0]==='otp')[1];
  assert.equal(otp.email,'james@clinic.test');
  assert.equal(otp.options.emailRedirectTo,'https://board.test/');
  assert.ok(b.doc.getElementById('auth-code'),'code screen shown');
  b.doc.getElementById('auth-code').value='12 34 56';
  await submit(b.doc,'auth-code-form');
  assert.equal(JSON.stringify(b.fake.calls.find(c=>c[0]==='verify')[1]),JSON.stringify({email:'james@clinic.test',token:'123456',type:'email'}));
  assert.equal(b.doc.getElementById('auth-gate'),null,'gate removed after sign-in');
  assert.equal(b.run('currentUser'),'James Wright','name comes from the team list');
  assert.ok(b.fake.calls.some(c=>c[0]==='from'&&c[1]==='tasks'),'board data loaded after sign-in');
  assert.ok(b.doc.getElementById('sign-out-btn'));
  // Signing out clears this browser's board data but leaves other keys.
  await b.run('signOutBoard()');for(let i=0;i<5;i++)await tick();
  assert.ok(b.fake.calls.some(c=>c[0]==='signOut'));
  assert.ok(![...b.cache.keys()].some(k=>k.startsWith('emr-')),'emr- keys cleared');
  assert.equal(b.cache.get('other-key'),'keep');
  assert.ok(b.reloaded());

  // 2. Signed in but not on the team list: no data, a clear message.
  b=await boot({session:{user:{email:'stranger@else.test'}},rpc:{data:null,error:null}});
  assert.match(b.doc.getElementById('auth-gate').textContent,/not on the team list/);
  assert.match(b.doc.getElementById('auth-gate').textContent,/stranger@else\.test/);
  assert.ok(!b.fake.calls.some(c=>c[0]==='from'));

  // 3. Before the database step, the access function is missing: signed-in people get in.
  b=await boot({session:{user:{email:'asif@clinic.test'}},rpc:{data:null,error:{code:'PGRST202',message:'Could not find the function public.hfh_team_member'}}});
  assert.equal(b.doc.getElementById('auth-gate'),null);
  assert.ok(b.fake.calls.some(c=>c[0]==='from'&&c[1]==='tasks'));

  // 4. Friendly errors for email rate limits and wrong codes; escaping of the email.
  b=await boot({otpError:{message:'email rate limit exceeded'},verifyError:{message:'Token has expired or is invalid'},rpc:{data:null,error:null}});
  b.doc.getElementById('auth-email').value='a@b.co';
  await submit(b.doc,'auth-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/Too many sign-in emails/);
  b.run(`authEmail='<img src=x>@b.co';showCodeEntry()`);
  assert.ok(!b.doc.getElementById('auth-gate').innerHTML.includes('<img'),'email is escaped');
  b.doc.getElementById('auth-code').value='999999';
  await submit(b.doc,'auth-code-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/wrong or has expired/);

  console.log('Passed: sign-in gate before any data, email and code validation, code sign-in, team name, not-on-team screen, pre-migration access, sign-out clearing, and friendly errors.');
})().catch(e=>{console.error(e);process.exit(1);});
