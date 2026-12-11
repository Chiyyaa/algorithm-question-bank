const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url'),{PGlite}=require('@electric-sql/pglite');
const root=path.resolve(__dirname,'..'),ids={a:'10000000-0000-4000-8000-000000000001',b:'10000000-0000-4000-8000-000000000002',disabled:'10000000-0000-4000-8000-000000000003'};
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated;`);
 for(const f of ['schema.sql','migrations/20261017-collaboration-formats-units.sql','migrations/20261030-question-replacement.sql','migrations/20261201-public-contributions.sql','migrations/20261209-account-portal.sql','migrations/20261210-admin-console.sql','migrations/20261211-exam-battle.sql','migrations/20261211-exam-skills.sql','migrations/20261211-lemon-festival.sql'])await db.exec(fs.readFileSync(path.join(root,'backend',f),'utf8'));
 for(const [name,id]of Object.entries(ids)){await db.query('insert into auth.users values($1,$2,now())',[id,name+'@fixture.test']);await db.query("insert into public.collaboration_members(user_id,email,display_name,role,active,username) values($1,$2,$3,$4,$5,'user_'||$3)",[id,name+'@fixture.test',name,name==='a'?'admin':'user',name!=='disabled']);}
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);for(const table of ['exam_matches','exam_ratings','exam_seasons'])await assert.rejects(()=>db.query('select * from public.'+table),/permission denied/);await assert.rejects(()=>db.query("select public.exam_home($1,'algorithm')",[ids.a]),/permission denied/);await db.exec('reset role');}
 await db.exec('set role service_role');await assert.rejects(()=>db.query("select public.exam_award($1,'trial-20261211','algorithm','cpu','win',0)",[ids.a]),/permission denied/);await db.exec('reset role');
 const core=await import(pathToFileURL(path.join(root,'worker/exam-battle.js'))),practice=await import(pathToFileURL(path.join(root,'js/practice-core.js')));
 assert.deepEqual(practice.practiceUnits('algorithm'),['u7','u8']);assert.deepEqual(core.EXAM_UNITS,{algorithm:'u11',os:'u9'});
 for(const [points,r,level]of [[0,0,'easy'],[0,.4999,'easy'],[0,.5,'standard'],[269,.9999,'standard'],[270,.1999,'easy'],[270,.2,'standard'],[270,.6999,'standard'],[270,.7,'challenge'],[420,.0099,'easy'],[420,.01,'standard'],[420,.2499,'standard'],[420,.25,'challenge']])assert.equal(core.cpuLevel(points,r),level);
 const params={exam_home:['p_user','p_subject'],exam_read:['p_user','p_id'],exam_create:['p_user','p_id','p_state'],exam_join:['p_user','p_code'],exam_commit:['p_user','p_id','p_revision','p_state'],exam_void:['p_admin','p_code','p_reason'],exam_skill_cast:['p_user','p_id','p_cast'],exam_daily_claim:['p_user'],exam_bounty_use:['p_user','p_id']};
 const env={ACCOUNT_SYSTEM_ENABLED:'true',SUPABASE_URL:'https://fixture.test',SUPABASE_SECRET_KEY:'PRIVATE_TEST_SECRET',ACCOUNT_RATE:{limit:async()=>({success:true})},ASSETS:{fetch:async req=>{const file=new URL(req.url).pathname;return Response.json(JSON.parse(fs.readFileSync(root+file,'utf8')));}},__fetch:async(input,options={})=>{
  const u=new URL(input);
  if(u.pathname==='/auth/v1/user'){const key=options.headers.Authorization?.slice(7);return ids[key]?Response.json({id:ids[key]}):Response.json({error:'invalid'},{status:401});}
  if(u.pathname.endsWith('collaboration_members')){const id=u.searchParams.get('user_id')?.slice(3);return Response.json((await db.query('select user_id,display_name,role,active,username from public.collaboration_members where user_id=$1',[id])).rows);}
  const name=u.pathname.split('/').at(-1);if(params[name]){const b=JSON.parse(options.body);try{const args=params[name].map(k=>b[k]),data=(await db.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') data',args)).rows[0].data;return Response.json(data);}catch(e){return Response.json({message:e.message,code:e.code},{status:e.code==='40001'?409:400});}}
  throw Error('Unexpected upstream '+u.pathname);
 }};
 const req=(action,b={},token='a',headers={})=>new Request('https://bank.test/api/exam/'+action,{method:'POST',headers:{Origin:'https://bank.test','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.3',...(token?{Authorization:'Bearer '+token}:{}),...headers},body:JSON.stringify(b)});
 async function call(action,b={},token='a'){const response=await core.handleExam(req(action,b,token),env),data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;}
 assert.equal((await core.handleExam(req('home',{subject:'algorithm'},null),env)).status,401);
 assert.equal((await core.handleExam(req('home',{subject:'algorithm'},'disabled'),env)).status,403);
 assert.equal((await core.handleExam(req('home',{subject:'algorithm'},'a',{Origin:'https://evil.test'}),env)).status,403);
 await db.exec('set role service_role');
 let home=await call('home',{subject:'algorithm'});assert.equal(home.board.length,4);assert.deepEqual(home.board.slice(0,3).map(p=>[p.name,p.points,p.computer]),[['玩家A',90,true],['玩家B',80,true],['湯凱翔',70,true]]);assert.equal(home.own.position,4);
 const id=crypto.randomUUID();let game=await call('create',{id,subject:'algorithm',kind:'cpu',mode:'ranked',questions:[{answer:'fake'}],score:8,level:'challenge'});
 assert.equal(game.status,'waiting');assert.equal(game.questions.length,0);
 const privateState=(await db.query('select state from public.exam_matches where id=$1',[id])).rows[0].state;
 assert.ok(privateState.questions.every(q=>q.unit==='u11'));assert.equal(privateState.questions.length,8);
 assert.notEqual(privateState.cpu.level,'challenge','ranked difficulty cannot be selected by the client');
 assert.equal((await call('create',{id,subject:'algorithm',kind:'cpu',mode:'ranked'})).id,id,'create retries are idempotent');
 assert.equal((await core.handleExam(req('state',{id},'b'),env)).status,400);
 game=await call('ready',{id});assert.equal(game.deadline-game.startedAt,1200000);
 assert.ok(game.questions.every(q=>q.answerText===undefined&&q.expected===undefined&&q.answers===undefined));assert.equal(game.players[1].score,undefined);
 const responses=privateState.questions.map(q=>q.kind==='fill'?q.answers:q.expected);
 game=await call('save',{id,responses,score:0});assert.equal(game.players[0].score,undefined);
 const finished=await call('submit',{id,responses,score:0,points:9999});assert.equal(finished.status,'finished');assert.equal(finished.players[0].score,8);assert.ok(finished.questions.every(q=>q.answerText));
 const points=(await call('home',{subject:'algorithm'})).rating.points;
 const again=await call('submit',{id,responses});assert.equal(again.players[0].award.after,points);assert.equal((await call('home',{subject:'algorithm'})).rating.points,points);
 // Human room, independent actors, ready barrier, no verification question and exact-once settlement.
 const humanId=crypto.randomUUID();let human=await call('create',{id:humanId,subject:'os',kind:'human',mode:'ranked'});
 let guest=await call('join',{code:human.code},'b');assert.equal(guest.seat,1);assert.equal(guest.unit,'u9');
 human=await call('ready',{id:humanId});assert.equal(human.status,'waiting');guest=await call('ready',{id:humanId},'b');assert.equal(guest.status,'playing');
 const qs=(await db.query('select state from public.exam_matches where id=$1',[humanId])).rows[0].state.questions;
 const correct=qs.map(q=>q.kind==='fill'?q.answers:q.expected);
 human=await call('submit',{id:humanId,responses:correct});assert.equal(human.status,'playing');assert.equal(human.questions[0].answerText,undefined);
 const ended=await call('submit',{id:humanId,responses:[]},'b');assert.equal(ended.status,'finished');assert.equal(ended.winner,0);assert.equal(ended.players[0].award.delta,45);assert.equal(ended.players[1].award.delta,0);
 const stale=await db.query('select revision,state from public.exam_matches where id=$1',[humanId]);await assert.rejects(()=>db.query('select public.exam_commit($1,$2,$3,$4)',[ids.a,humanId,stale.rows[0].revision-1,stale.rows[0].state]),/EXAM_CONFLICT/);
 assert.equal((await core.handleExam(req('void',{code:human.code,reason:'fixture server fault'},'b'),env)).status,403);
 await call('void',{code:human.code,reason:'fixture server fault'});assert.equal((await call('home',{subject:'os'})).rating.points,0);
 await call('void',{code:human.code,reason:'idempotent retry'});assert.equal((await call('home',{subject:'os'})).rating.stats.human.wins,0);
 const raceId=crypto.randomUUID();await call('create',{id:raceId,subject:'algorithm',kind:'cpu',mode:'ranked'});await call('ready',{id:raceId});
 const raceQ=(await db.query('select state from public.exam_matches where id=$1',[raceId])).rows[0].state.questions,raceA=raceQ.map(q=>q.kind==='fill'?q.answers:q.expected);
 const concurrent=await Promise.all([call('submit',{id:raceId,responses:raceA}),call('submit',{id:raceId,responses:raceA})]);
 assert.equal(concurrent[0].players[0].award.after,concurrent[1].players[0].award.after);assert.equal((await call('home',{subject:'algorithm'})).rating.stats.cpu.wins,2);
 await call('void',{code:finished.code,reason:'replay fixture'});const rebuilt=(await call('home',{subject:'algorithm'})).rating;
 assert.equal(rebuilt.points,45);assert.equal(rebuilt.buff,false);assert.equal(rebuilt.stats.cpu.wins,1);
 const practiceId=crypto.randomUUID();await call('create',{id:practiceId,subject:'algorithm',kind:'cpu',mode:'practice',level:'challenge'});const practiceState=await call('ready',{id:practiceId});assert.equal(practiceState.players[1].level,'challenge');
 await call('submit',{id:practiceId,responses:[]});assert.equal((await call('home',{subject:'algorithm'})).rating.points,45);assert.equal((await call('home',{subject:'algorithm'})).rating.stats.cpu.wins,1);
 // Grade equivalence, three-second boundary and reconnect/timeout behavior.
 const sample={id:'fixture',code:'ABCDEF12',subject:'algorithm',kind:'human',mode:'ranked',status:'playing',startedAt:10000,deadline:1210000,questions:Array.from({length:8},()=>({kind:'single',options:['A','B'],expected:[0]})),players:[{userId:ids.a,name:'a',ready:true,submitted:true,draftScore:4,responses:[],elapsedMs:1000,lastSeen:10000},{userId:ids.b,name:'b',ready:true,submitted:true,draftScore:4,responses:[],elapsedMs:3999,lastSeen:10000}]};
 assert.equal(core.transition(sample,ids.a,'state',{},11000).winner,null);sample.players[1].elapsedMs=4000;assert.equal(core.transition(sample,ids.a,'state',{},11000).winner,0);
 sample.players.forEach(p=>{p.submitted=false;p.forfeit=false;});sample.players[0].lastSeen=69999;
 const disconnect=core.transition(sample,ids.a,'state',{},70000);assert.equal(disconnect.players[1].forfeit,true);assert.equal(disconnect.winner,0);
 sample.players.forEach(p=>{p.lastSeen=10000;p.submitted=false;p.forfeit=false;});assert.equal(core.transition(sample,ids.a,'state',{},70000).reason,'system_void');
 sample.players.forEach(p=>p.lastSeen=1209999);const timeout=core.transition(sample,ids.a,'state',{},1210000);assert.equal(timeout.status,'finished');assert.equal(timeout.players[0].elapsedMs,1200000);
 // Tier-specific rewards, buff preservation, two-game shield floor and once-per-season grants.
 await db.exec('reset role');
 async function seed(points,opts={}){await db.query("update public.exam_ratings set points=$1,buff=$2,protection=$3,protected_tier=$4,reached=$5 where user_id=$6 and subject='algorithm'",[points,opts.buff||false,opts.protection||0,opts.protectedTier||0,opts.reached||[0],ids.a]);}
 async function award(outcome,start){return (await db.query("select public.exam_award($1,'trial-20261211','algorithm','cpu',$2,$3) data",[ids.a,outcome,start])).rows[0].data;}
 for(const [p,win,loss,draw]of [[0,45,0,20],[60,35,0,10],[150,25,0,10],[270,20,-10,10],[420,20,-15,10]]){for(const [outcome,delta]of [['win',win],['loss',loss],['draw',draw]]){await seed(p,{reached:[0,1,2,3,4]});assert.equal((await award(outcome,p)).delta,delta);}}
 await seed(45);let a=await award('win',45);assert.equal(a.after,90);assert.equal(a.newBuff,true);assert.equal(a.protection,2);
 a=await award('draw',90);assert.equal(a.delta,10);assert.equal(a.buff,true);a=await award('win',100);assert.equal(a.delta,70);assert.equal(a.tier,2);assert.equal(a.newBuff,true);
 a=await award('loss',170);assert.equal(a.delta,0);assert.equal(a.buff,false);
 await seed(270,{buff:true,reached:[0,1,2,3]});a=await award('loss',270);assert.equal(a.delta,0);assert.equal(a.buff,false);
 await seed(270,{protection:1,protectedTier:3,reached:[0,1,2,3]});a=await award('loss',270);assert.equal(a.after,270);a=await award('loss',270);assert.equal(a.after,260);a=await award('win',260);assert.equal(a.newBuff,false);assert.equal(a.buff,false);
 // No cross-subject rating changes; leaderboard membership/name changes are read live.
 assert.equal((await call('home',{subject:'os'})).rating.points,0);await seed(500,{reached:[0,1,2,3,4]});home=await call('home',{subject:'algorithm'});assert.equal(home.board[0].id,ids.a);
 for(let i=0;i<12;i++){const id=crypto.randomUUID(),name='fixture'+i;await db.query('insert into auth.users values($1,$2,now())',[id,name+'@test.invalid']);await db.query("insert into public.collaboration_members(user_id,email,display_name,username,role) values($1,$2,$3,$3,'user')",[id,name+'@test.invalid',name]);await db.query("insert into public.exam_ratings(season,subject,user_id,points) values('trial-20261211','algorithm',$1,$2)",[id,200+i]);}
 await seed(0);home=await call('home',{subject:'algorithm'});assert.equal(home.board.length,10);assert.ok(home.own.position>10);assert.equal(home.own.id,ids.a);
 console.log('PASS exam battle: protected SQL/Worker, U11/U9 only, immutable server answer keys, bot probabilities, 20-minute rooms, no verification quiz, human readiness, exact-once awards, all tiers/buffs/demotion rules, replay/conflict security, reconnects/timeouts, seed leaderboard and separate subjects');
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
