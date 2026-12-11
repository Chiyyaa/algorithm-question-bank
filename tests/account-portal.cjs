const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {PGlite}=require('@electric-sql/pglite');const root=path.resolve(__dirname,'..');
const ids={admin:'10000000-0000-4000-8000-000000000001',contributor:'10000000-0000-4000-8000-000000000002',user:'10000000-0000-4000-8000-000000000003',disabled:'10000000-0000-4000-8000-000000000004'};
(async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated;`);
 for(const f of ['schema.sql','migrations/20261017-collaboration-formats-units.sql','migrations/20261030-question-replacement.sql','migrations/20261201-public-contributions.sql','migrations/20261209-account-portal.sql','migrations/20261210-admin-console.sql'])await db.exec(fs.readFileSync(path.join(root,'backend',f),'utf8'));
 for(const [role,id]of Object.entries(ids)){await db.query('insert into auth.users values($1,$2,now())',[id,role+'@example.com']);await db.query('insert into public.collaboration_members(user_id,email,display_name,role,active,username) values($1,$2,$3,$4,$5,$3)',[id,role+'@example.com',role,role==='disabled'?'user':role,role!=='disabled']);}
 await db.exec('set role service_role');await assert.rejects(()=>db.query('select public.site_lockdown_bank($1)',[ids.user]),/ADMIN_REQUIRED/);await db.query('select public.site_lockdown_bank($1)',[ids.admin]);await db.exec('reset role');
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(()=>db.query('select * from public.published_question_feed'),/permission denied/);await assert.rejects(()=>db.query('select content from public.public_contributed_questions'),/permission denied/);await assert.rejects(()=>db.query('select public.public_question_feed_counts()'),/permission denied/);await assert.rejects(()=>db.query('select public.site_portal_status()'),/permission denied/);await assert.rejects(()=>db.query("insert into public.site_blocks(kind,reason,created_by) values('ip','x',$1)",[ids.admin]),/permission denied/);await db.exec('reset role');}
 for(const [role,id]of Object.entries(ids)){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');const result=await db.query('select public.collaboration_is_member() ok');assert.equal(result.rows[0].ok,['admin','contributor'].includes(role));assert.equal((await db.query('select * from public.site_visitors')).rows.length,0);await db.exec('reset role');}
 await db.exec('set role service_role');assert.equal((await db.query('select public.site_portal_status() s')).rows[0].s.schema,1);
 await db.query('select public.site_record_visit($1,$2,$3,$4,$5,$6,$7)',['a'.repeat(64),'192.0.2.9','Windows Chrome',ids.user,80,'/algorithm-Karina/',true]);await db.query('select public.site_record_visit($1,$2,$3,$4,$5,$6,$7)',['a'.repeat(64),'192.0.2.9','Windows Chrome',ids.user,50,'/algorithm-Karina/',false]);const visitor=(await db.query('select * from public.site_visitors')).rows[0];assert.equal(Number(visitor.request_count),130);assert.equal(Number(visitor.peak_minute_count),130);

 // Initial migration must physically delete expired visitors and preserve recent groups and IP bans.
 await db.query("insert into public.site_visitors(visitor_key,ip,user_agent,first_seen,last_seen) values($1,'192.0.2.21','recent',now()-interval '2 days',now()-interval '10 minutes'),($2,'192.0.2.22','expired',now()-interval '2 days',now()-interval '61 minutes')",['b'.repeat(64),'c'.repeat(64)]);
 await db.query("insert into public.site_blocks(kind,ip,reason,created_by) values('ip','192.0.2.22','preserve permanent ban',$1)",[ids.admin]);
 await db.exec('reset role');await db.exec(fs.readFileSync(path.join(root,'backend/migrations/20261210-visitor-retention.sql'),'utf8'));await db.exec('set role service_role');
 assert.equal((await db.query('select count(*) n from public.site_visitors')).rows[0].n,2);
 assert.equal((await db.query('select count(*) n from public.site_blocks')).rows[0].n,1);
 assert.equal((await db.query('select count(*) n from public.collaboration_members')).rows[0].n,4);
 // A fresh visit prunes stale groups before capacity checks; a returning expired group restarts its count.
 await db.query("update public.site_visitors set last_seen=now()-interval '2 hours' where visitor_key=$1",['b'.repeat(64)]);
 await db.query('select public.site_record_visit($1,$2,$3,$4,$5,$6,$7)',['b'.repeat(64),'192.0.2.21','recent',ids.user,3,'/algorithm-Karina/',true]);
 assert.equal(Number((await db.query('select request_count from public.site_visitors where visitor_key=$1',['b'.repeat(64)])).rows[0].request_count),3);
 // Exact cutoff is retained, older by one second is deleted. All statements share the same DB clock.
 await db.exec('begin');
 await db.query("insert into public.site_visitors(visitor_key,ip,user_agent,last_seen) values($1,'192.0.2.23','boundary',now()-interval '1 hour'),($2,'192.0.2.24','old',now()-interval '1 hour 1 second')",['d'.repeat(64),'e'.repeat(64)]);
 const pruned=(await db.query('select public.site_prune_visitors() result')).rows[0].result;assert.equal(pruned.deleted,1);assert.ok(Number.isFinite(Date.parse(pruned.cutoff)));
 assert.equal((await db.query('select count(*) n from public.site_visitors where visitor_key=$1',['d'.repeat(64)])).rows[0].n,1);
 await db.exec('rollback');
 await db.exec('reset role');for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(()=>db.query('select public.site_prune_visitors()'),/permission denied/);await db.exec('reset role');}await db.exec('set role service_role');
 console.log('PASS one-hour retention: initial and on-visit physical pruning, last_seen cutoff boundary, returning group reset, members/IP bans preserved, service-only cleanup');
 const requestId='20000000-0000-4000-8000-000000000001';await db.query("insert into public.site_account_requests(id,kind,username,display_name,contact,requested_role) values($1,'reset','user','User','manual contact','user')",[requestId]);await assert.rejects(()=>db.query('select public.site_claim_request($1,$2,true,$3)',[requestId,ids.user,'test']),/ADMIN_REQUIRED/);await db.query('select public.site_claim_request($1,$2,false,$3)',[requestId,ids.admin,'verified']);await assert.rejects(()=>db.query('select public.site_claim_request($1,$2,true,$3)',[requestId,ids.admin,'test']),/REQUEST_NOT_PENDING/);await db.exec('reset role');console.log('PASS portal database: roles, RLS, no public direct bank access, private IP data, bounded visit aggregation and atomic admin review');
 }finally{await db.close();}
 const {handleAccounts,guardCookie}=await import(pathToFileURL(path.join(root,'worker/account-portal.js'))),{createSiteGuard}=await import(pathToFileURL(path.join(root,'worker/site-guard.js'))),{publicBank}=await import(pathToFileURL(path.join(root,'worker/public-bank.js')));
 let blocks=[],limited=false,calls=[],writes=[],bankReads=0,registrationFailure=null;const registrations=[],authCreates=[],signupPasswords=new Map();
 const members=Object.entries(ids).map(([role,id])=>({user_id:id,username:role,email:role+'@example.com',display_name:role,role:role==='disabled'?'user':role,active:role!=='disabled'}));
 const env={ACCOUNT_SYSTEM_ENABLED:'true',SITE_GUARD_ENABLED:'true',SUPABASE_URL:'https://fixture.test',SUPABASE_SECRET_KEY:'PRIVATE-SERVICE-KEY',TURNSTILE_SECRET_KEY:'PRIVATE-TURNSTILE',TURNSTILE_SITE_KEY:'public',ACCOUNT_RATE:{limit:async()=>({success:!limited})},PUBLIC_READ_RATE:{limit:async()=>({success:!limited})},ASSETS:{fetch:async()=>new Response('static')},__fetch:async(input,options={})=>{
 const u=new URL(input);calls.push({path:u.pathname,body:options.body});
 if(u.hostname==='challenges.cloudflare.com')return Response.json({success:true,hostname:'bank.test',action:'account-request'});
 if(u.pathname==='/auth/v1/token'){const b=JSON.parse(options.body);const m=members.find(m=>m.email===b.email);return m&&b.password===(signupPasswords.get(m.email)||'valid-password')?Response.json({access_token:m.username,refresh_token:'refresh',user:{id:m.user_id}}):Response.json({message:'Invalid login credentials'},{status:400});}
 if(u.pathname==='/auth/v1/admin/users'&&options.method==='POST'){authCreates.push(JSON.parse(options.body));signupPasswords.set(authCreates.at(-1).email,authCreates.at(-1).password);return registrationFailure==='auth'?Response.json({error:'uncertain'},{status:500}):Response.json({id:crypto.randomUUID()});}
 if(u.pathname==='/auth/v1/user'){const key=options.headers.Authorization?.replace('Bearer ','');const m=members.find(m=>m.username===key);return m?Response.json({id:m.user_id}):Response.json({error:'invalid'},{status:401});}
 if(u.pathname.endsWith('site_prune_visitors'))return Response.json({cutoff:new Date(Date.now()-3600000).toISOString(),deleted:2});
 if(u.pathname.includes('site_portal_status'))return Response.json({schema:1,legacyReadsEnabled:false});
 if(u.pathname.endsWith('site_record_visit')){writes.push(JSON.parse(options.body));return Response.json(true);}
 if(u.pathname.endsWith('collaboration_members')){if(options.method==='POST'){if(registrationFailure==='member')return Response.json({error:'fixture'},{status:500});const m=JSON.parse(options.body);members.push(m);writes.push(m);return Response.json([m]);}let result=members;for(const k of ['user_id','username','email'])if(u.searchParams.has(k))result=result.filter(m=>m[k]===u.searchParams.get(k).slice(3));if(u.searchParams.get('active')==='eq.false')result=result.filter(m=>!m.active);return Response.json(result);}
 if(u.pathname.endsWith('site_blocks')){if(options.method==='POST'){const b=JSON.parse(options.body);return Response.json([{...b,id:'30000000-0000-4000-8000-000000000001'}]);}let result=blocks;if(u.searchParams.get('kind')==='eq.account')result=result.filter(b=>b.kind==='account'&&b.user_id===u.searchParams.get('user_id').slice(3));return Response.json(result);}
 if(u.pathname.endsWith('site_visitors'))return Response.json([{ip:'192.0.2.9'}]);
 if(u.pathname.endsWith('published_question_feed')||u.pathname.endsWith('question_replacements')||u.pathname.endsWith('public_question_feed_counts')){bankReads++;return Response.json([]);}
 if(u.pathname.endsWith('site_account_requests')){
  if(options.method==='POST'){const b=JSON.parse(options.body);if(registrations.some(r=>r.id===b.id||r.username===b.username&&['pending','processing','needs_check'].includes(r.status)))return Response.json({error:'duplicate'},{status:409});registrations.push(b);writes.push(b);return Response.json([b]);}
  if(options.method==='PATCH'){const b=JSON.parse(options.body);if(registrationFailure==='completion'&&b.status==='completed')return Response.json({error:'fixture'},{status:500});Object.assign(registrations.find(r=>r.id===u.searchParams.get('id').slice(3)),b);writes.push(b);return Response.json([]);}
 }
 return Response.json([]);
 }};
 const req=(path,body,token,extra={})=>new Request('https://bank.test/api/accounts/'+path,{method:body===undefined?'GET':'POST',headers:{Origin:'https://bank.test','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.10',...(token?{Authorization:'Bearer '+token}:{}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
 assert.equal((await handleAccounts(req('admin'),env)).status,401);assert.equal((await handleAccounts(req('admin',undefined,'user'),env)).status,403);assert.equal((await handleAccounts(req('admin',undefined,'contributor'),env)).status,403);assert.equal((await handleAccounts(req('admin',undefined,'admin'),env)).status,200);assert.equal((await handleAccounts(req('me',undefined,'disabled'),env)).status,403);
 const cleanupCalls=calls.filter(c=>c.path.endsWith('/site_prune_visitors'));assert.equal(cleanupCalls.length,1,'only the authenticated admin read can trigger cleanup');
 assert.ok(calls.some(c=>c.path.endsWith('/site_visitors')));
 assert.equal((await handleAccounts(req('login',{account:'contributor',password:'bad'}),env)).status,401);const logged=await handleAccounts(req('login',{account:'contributor',password:'valid-password'}),env);assert.equal(logged.status,200);assert.match(logged.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);assert.equal((await logged.json()).member.role,'contributor');
 assert.equal((await handleAccounts(req('block',{kind:'ip',target:'192.0.2.10',seconds:3600,reason:'test'},'admin'),env)).status,400);assert.equal((await handleAccounts(req('block',{kind:'ip',target:'192.0.2.9',seconds:3600,reason:'test'},'admin'),env)).status,200);assert.equal((await handleAccounts(req('block',{kind:'ip',target:'192.0.2.9',seconds:null,reason:'test'},'admin'),env)).status,200);assert.equal((await handleAccounts(req('block',{kind:'account',target:ids.admin,seconds:null,reason:'test'},'admin'),env)).status,400);
 assert.equal((await handleAccounts(req('request',{id:'20000000-0000-4000-8000-000000000002',kind:'create',username:'new-user',name:'New',contact:'manual',reason:'',role:'admin',token:'proof'}),env)).status,400);
 assert.equal((await handleAccounts(req('request',{id:'20000000-0000-4000-8000-000000000002',kind:'disable',username:'contributor',name:'Name',contact:'manual',reason:'',role:'user',token:'proof'},'user'),env)).status,400);

 const apply={id:'20000000-0000-4000-8000-000000000007',kind:'create',username:'new-user',name:'New',reason:' 我是[12345678] ',password:'Signup123',token:'proof'};
 for(const reason of [undefined,'','   '])assert.equal((await handleAccounts(req('request',{...apply,reason}),env)).status,400);
 for(const password of [undefined,'short','abcdefgh!'])assert.equal((await handleAccounts(req('request',{...apply,password}),env)).status,400);
 const registered=await handleAccounts(req('request',apply),env);assert.equal(registered.status,200);assert.match((await registered.json()).message,/已啟用/);
 const registration=registrations[0],newMember=members.find(m=>m.username===apply.username);
 assert.equal(registration.contact,'');assert.equal(registration.reason,'我是[12345678]');assert.equal(registration.requested_role,'user');assert.equal(registration.status,'completed');
 assert.equal(newMember.role,'user');assert.equal(newMember.active,true);assert.equal(registration.result_user_id,newMember.user_id);assert.equal(authCreates[0].password,'Signup123');
 const signupLogin=await handleAccounts(req('login',{account:apply.username,password:apply.password}),env);assert.equal(signupLogin.status,200);assert.equal((await signupLogin.json()).member.role,'user');
 assert.equal((await handleAccounts(req('admin',undefined,apply.username),env)).status,403);
 assert.equal((await handleAccounts(req('request',apply),env)).status,409);assert.equal(authCreates.length,1);
 for(const [i,phase]of ['auth','member','completion'].entries()){
  registrationFailure=phase;const payload={...apply,id:'20000000-0000-4000-8000-00000000001'+i,username:'failure-'+phase};
  const result=await handleAccounts(req('request',payload),env);assert.equal(result.status,phase==='completion'?200:503);
  const record=registrations.find(r=>r.id===payload.id);assert.equal(record.status,phase==='completion'?'processing':'needs_check');
  const count=authCreates.length;assert.equal((await handleAccounts(req('request',payload),env)).status,409);assert.equal(authCreates.length,count,'unknown results never create Auth twice');
 }
 registrationFailure=null;
 console.log('PASS immediate registration: required reason/password, fixed active user, duplicate reservation, failure retention and no automatic Auth retries');
 for(const kind of ['reset','disable'])assert.equal((await handleAccounts(req('request',{...apply,kind}),env)).status,400);
 assert.equal((await handleAccounts(req('request',{...apply,role:'contributor'}),env)).status,400);
 assert.equal((await handleAccounts(req('password',{password:'12345678'}),env)).status,401);
 for(const password of ['1234567','abcd!234','abcdefgh','12345678','AbCd1234']){
  assert.equal((await handleAccounts(req('password',{password},'user'),env)).status,/^[A-Za-z0-9]{8,128}$/.test(password)?200:400);
 }
 for(const action of ['member-password','deactivate','activate','member-role']){
  const payload={userId:ids.user,password:'abcdefgh',role:'contributor'};
  assert.equal((await handleAccounts(req(action,payload,'user'),env)).status,403);
  assert.equal((await handleAccounts(req(action,{...payload,userId:ids.admin},'admin'),env)).status,400);
  assert.equal((await handleAccounts(req(action,payload,'admin'),env)).status,200);
 }
 assert.equal((await handleAccounts(req('member-role',{userId:ids.user,role:'admin'},'admin'),env)).status,400);
 assert.equal((await handleAccounts(req('member-password',{userId:ids.user,password:'short'},'admin'),env)).status,400);
 assert.equal((await handleAccounts(req('block',{kind:'account',target:ids.user,seconds:null,reason:'test'},'admin'),env)).status,400);
 // Password values are sent only to Auth, never to audit/request/member storage.
 for(const c of calls.filter(c=>c.body&&!c.path.startsWith('/auth/')))assert.doesNotMatch(String(c.body),/Signup123|abcdefgh|AbCd1234/);
 limited=true;assert.equal((await handleAccounts(req('login',{account:'contributor',password:'valid-password'}),env)).status,429);limited=false;
 const staticReq=(cookie='',ip='192.0.2.9')=>new Request('https://bank.test/algorithm-Karina/',{headers:{'CF-Connecting-IP':ip,'User-Agent':'Windows Chrome','Accept':'text/html',Cookie:cookie}});
 blocks=[{kind:'ip',ip:'192.0.2.9',expires_at:new Date(Date.now()+3600000).toISOString()}];assert.equal((await createSiteGuard().check(staticReq(),env)).status,403);
 blocks=[{kind:'ip',ip:'192.0.2.9',expires_at:null}];assert.equal((await createSiteGuard().check(staticReq(),env)).status,403);
 blocks=[{kind:'ip',ip:'192.0.2.9',expires_at:new Date(Date.now()-1000).toISOString()}];assert.equal(await createSiteGuard().check(staticReq(),env),null);
 blocks=[];assert.equal(await createSiteGuard().check(staticReq(),env),null);assert.equal(await createSiteGuard().check(staticReq('qb_guard='+await guardCookie(env,ids.disabled)),env),null);
 blocks=[{kind:'account',user_id:ids.user,expires_at:null}];assert.equal(await createSiteGuard().check(staticReq('qb_guard='+await guardCookie(env,ids.user)),env),null);assert.equal((await handleAccounts(req('me',undefined,'user'),env)).status,200);
 assert.equal(await createSiteGuard().check(staticReq('qb_guard=forged.value'),env),null);
 blocks=[];const cacheMap=new Map();env.__cache={match:async r=>cacheMap.get(r.url)?.clone(),put:async(r,s)=>cacheMap.set(r.url,s)};const read=new Request('https://bank.test/api/public-bank/questions?subject=algorithm&unit=u7',{headers:{'CF-Connecting-IP':'192.0.2.9'}});await publicBank(read,env);const n=bankReads;await publicBank(read,env);assert.equal(bankReads,n);assert.equal((await publicBank(new Request('https://bank.test/api/public-bank/questions?subject=algorithm&unit=u7&offset=-1',{headers:{'CF-Connecting-IP':'192.0.2.9'}}),env)).status,400);limited=true;assert.equal((await publicBank(read,env)).status,429);
 // Exercise the actual submission route: a hidden form is not authorization.
 limited=false;blocks=[];env.SUBMISSION_ENABLED='true';env.ASSETS={fetch:async()=>Response.json({contributionCatalogRevision:'b'.repeat(64)})};
 const originalFetch=env.__fetch;env.__fetch=async(url,options)=>{if(url.includes('siteverify'))return Response.json({success:true,hostname:'bank.test',action:'question-contribution'});if(url.endsWith('/rpc/submit_public_contribution'))return Response.json({request_id:'20000000-0000-4000-8000-000000000009',added:1,duplicates:0,review:0,question_ids:[1000000099]});return originalFetch(url,options);};
 const worker=(await import(pathToFileURL(path.join(root,'worker/submissions.js')))).default;
 const submit=token=>new Request('https://bank.test/api/contributions/submit',{method:'POST',headers:{Origin:'https://bank.test','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.10',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({requestId:'20000000-0000-4000-8000-000000000009',subject:'algorithm',unit:'u7',questions:[{question:'isolated source test',type:'choice',options:['A. Yes','B. No'],correct_answer:'Yes',source_type:'單選'}],token:'fixture-proof'})});
 assert.equal((await worker.fetch(submit(),env)).status,401);assert.equal((await worker.fetch(submit('user'),env)).status,403);assert.equal((await worker.fetch(submit('disabled'),env)).status,403);assert.equal((await worker.fetch(submit('contributor'),env)).status,200);
 console.log('PASS portal Worker: admin-only records, role-gated login, disabled/blocked accounts, signed cookies, self-protection, 1h/permanent/expired/unblocked IP rules, forged-cookie rejection, rate limits, canonical cached bank gateway');
})().catch(e=>{console.error(e);process.exitCode=1});
