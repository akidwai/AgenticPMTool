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
      getSession:async()=>({data:{session:client._session||opts.session||null}}),
      onAuthStateChange:cb=>{client._onAuth=cb;return {data:{subscription:{unsubscribe(){}}}};},
      signInWithOtp:async a=>{calls.push(['otp',a]);return {error:opts.otpError||null};},
      verifyOtp:async a=>{calls.push(['verify',a]);const r=opts.verifyError?{data:null,error:opts.verifyError}:{data:{session:{user:{email:a.email}}},error:null};if(r.data){client._session=r.data.session;if(client._onAuth)client._onAuth('SIGNED_IN',r.data.session);}return r;},
      signInWithPassword:async a=>{calls.push(['password',a]);if(opts.passwordError)return {data:null,error:opts.passwordError};client._session={user:{email:a.email}};return {data:{session:client._session},error:null};},
      updateUser:async a=>{calls.push(['updateUser',a]);return {error:opts.updateError||null};},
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
  assert.ok(b.doc.getElementById('auth-email')&&b.doc.getElementById('auth-password'),'email and password fields');
  assert.ok(!b.fake.calls.some(c=>c[0]==='from'),'no board data requested before sign-in');
  b.doc.getElementById('auth-email').value='not-an-email';
  await submit(b.doc,'auth-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/valid email/);
  b.doc.getElementById('auth-email').value='  James@Clinic.test ';
  b.doc.getElementById('auth-password').value='';
  await submit(b.doc,'auth-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/Enter your password/);
  b.doc.getElementById('auth-password').value='correct horse 42';
  await submit(b.doc,'auth-form');
  assert.equal(JSON.stringify(b.fake.calls.find(c=>c[0]==='password')[1]),JSON.stringify({email:'james@clinic.test',password:'correct horse 42'}));
  assert.ok(!b.fake.calls.some(c=>c[0]==='otp'),'password sign-in sends no email');
  assert.equal(b.doc.getElementById('auth-gate'),null,'gate removed after sign-in');
  assert.equal(b.run('currentUser'),'James Wright','name comes from the team list');
  assert.ok(b.fake.calls.some(c=>c[0]==='from'&&c[1]==='tasks'),'board data loaded after sign-in');
  assert.ok(b.doc.getElementById('sign-out-btn')&&b.doc.getElementById('change-password-btn'));
  // Changing the password from the board: validation, save, and the board stays open.
  await b.doc.getElementById('change-password-btn').onclick();for(let i=0;i<5;i++)await tick();
  assert.match(b.doc.getElementById('auth-gate').textContent,/Change your password/);
  b.doc.getElementById('auth-new-password').value='short1';b.doc.getElementById('auth-new-password2').value='short1';
  await submit(b.doc,'auth-pw-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/at least 10/);
  b.doc.getElementById('auth-new-password').value='onlyletterspassword';b.doc.getElementById('auth-new-password2').value='onlyletterspassword';
  await submit(b.doc,'auth-pw-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/letters and numbers/);
  b.doc.getElementById('auth-new-password').value='NewPassword2026';b.doc.getElementById('auth-new-password2').value='NewPassword2027';
  await submit(b.doc,'auth-pw-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/don't match/);
  b.doc.getElementById('auth-new-password2').value='NewPassword2026';
  await submit(b.doc,'auth-pw-form');
  assert.equal(JSON.stringify(b.fake.calls.find(c=>c[0]==='updateUser')[1]),JSON.stringify({password:'NewPassword2026'}));
  assert.equal(b.doc.getElementById('auth-gate'),null,'change-password screen closes');
  // Signing out clears this browser's board data but leaves other keys.
  await b.run('signOutBoard()');for(let i=0;i<5;i++)await tick();
  assert.ok(b.fake.calls.some(c=>c[0]==='signOut'));
  assert.ok(![...b.cache.keys()].some(k=>k.startsWith('emr-')),'emr- keys cleared');
  assert.equal(b.cache.get('other-key'),'keep');
  assert.ok(b.reloaded());

  // 1b. Wrong password: a clear message pointing to the reset.
  b=await boot({passwordError:{message:'Invalid login credentials'},rpc:{data:null,error:null}});
  b.doc.getElementById('auth-email').value='a@b.co';b.doc.getElementById('auth-password').value='nope';
  await submit(b.doc,'auth-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/incorrect.*Forgot password/);

  // 1c. First time or forgotten password: code by email, then choose a password, then the board opens.
  b=await boot({rpc:{data:{email:'new@clinic.test',name:'Muhammad Anas',role:'member'},error:null}});
  b.doc.getElementById('auth-email').value='New@Clinic.test';
  await b.doc.getElementById('auth-forgot').onclick();
  assert.ok(b.doc.getElementById('auth-reset-form'));
  assert.equal(b.doc.getElementById('auth-email').value,'new@clinic.test','email carried over');
  await submit(b.doc,'auth-reset-form');
  assert.equal(b.fake.calls.find(c=>c[0]==='otp')[1].email,'new@clinic.test');
  b.doc.getElementById('auth-code').value='12 34 56';
  await submit(b.doc,'auth-code-form');
  assert.equal(JSON.stringify(b.fake.calls.find(c=>c[0]==='verify')[1]),JSON.stringify({email:'new@clinic.test',token:'123456',type:'email'}));
  assert.match(b.doc.getElementById('auth-gate').textContent,/Choose your password/,'the code alone does not open the board');
  assert.ok(!b.fake.calls.some(c=>c[0]==='from'),'no data before a password is chosen');
  b.doc.getElementById('auth-new-password').value='FirstPassword1';b.doc.getElementById('auth-new-password2').value='FirstPassword1';
  await submit(b.doc,'auth-pw-form');
  assert.equal(b.doc.getElementById('auth-gate'),null);
  assert.equal(b.run('currentUser'),'Muhammad Anas');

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
  b.run('showResetRequest()');
  b.doc.getElementById('auth-email').value='a@b.co';
  await submit(b.doc,'auth-reset-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/Too many sign-in emails/);
  b.run(`authEmail='<img src=x>@b.co';showCodeEntry()`);
  assert.ok(!b.doc.getElementById('auth-gate').innerHTML.includes('<img'),'email is escaped');
  b.doc.getElementById('auth-code').value='999999';
  await submit(b.doc,'auth-code-form');
  assert.match(b.doc.getElementById('auth-msg').textContent,/wrong or has expired/);

  console.log('Passed: sign-in gate before any data, password sign-in, wrong password, first-time and forgotten password via code, change password, password rules, team name, not-on-team screen, pre-migration access, sign-out clearing, and friendly errors.');
})().catch(e=>{console.error(e);process.exit(1);});
