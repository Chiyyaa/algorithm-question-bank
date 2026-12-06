const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const {readCatalog,makeParts,hash}=require('../scripts/contribution-catalog.cjs');
const {syncCatalog}=require('../scripts/sync-contribution-catalog.cjs');
const {deploy}=require('../scripts/deploy-cloudflare.cjs');
const root=path.resolve(__dirname,'..');
const make=question=>({question,type:'choice',options:['A. 甲','B. 乙'],correct_answer:'甲',source_type:'單選'});
(async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated;`);
  for(const f of ['schema.sql','migrations/20261017-collaboration-formats-units.sql','migrations/20261030-question-replacement.sql','migrations/20261201-public-contributions.sql'])await db.exec(fs.readFileSync(path.join(root,'backend',f),'utf8'));
  // Keep the original catalog as an independent reference for all real aliases/types.
  await db.exec(fs.readFileSync(path.join(root,'work/public-contribution-setup/catalog.sql'),'utf8'));
  const catalog=await readCatalog(root),prior=catalog.revision;
  await db.exec(fs.readFileSync(path.join(root,'backend/migrations/20261206-versioned-contribution-catalog.sql'),'utf8'));
  const rpc=(name,args)=>db.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args).then(r=>r.rows[0].result);
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   for(const [name,args] of [['public_catalog_status',[prior]],['begin_public_catalog',['b'.repeat(64),['a'.repeat(64)],1]],['stage_public_catalog_part',[prior,0,'[]']],['finish_public_catalog',[prior]]])await assert.rejects(()=>rpc(name,args),/permission denied/);
   await assert.rejects(()=>db.query('select * from public.public_catalog_entries'),/permission denied/);
   await db.exec('reset role');
  }
  await db.exec('set role service_role');
  await assert.rejects(()=>db.query('update public.public_catalog_versions set ready=true'),/permission denied/);
  assert.equal((await rpc('public_catalog_status',[prior])).ready,true);
  const send=(revision,q)=>rpc('submit_public_contribution',[randomUUID(),'os','u9',[q],randomUUID().replaceAll('-','').repeat(2),revision]);
  const version='b'.repeat(64),newQuestion=make('新版本的既有題'),second=make('新版本另一題');
  const row=q=>({subject_id:'os',unit_id:'u9',source_key:q.question,content:q});
  const parts=[JSON.stringify([row(newQuestion)]),JSON.stringify([row(second)])],hashes=parts.map(hash);
  await rpc('begin_public_catalog',[version,hashes,2]);
  await assert.rejects(()=>rpc('begin_public_catalog',[version,hashes,3]),/CATALOG_MANIFEST_CONFLICT/);
  await assert.rejects(()=>rpc('finish_public_catalog',[version]),/CATALOG_PARTS_MISSING/);
  await assert.rejects(()=>send(version,newQuestion),/CATALOG_OUTDATED/);
  await assert.rejects(()=>rpc('stage_public_catalog_part',[version,0,'[]']),/CATALOG_PART_INVALID/);
  await assert.rejects(()=>rpc('stage_public_catalog_part',[version,2,parts[0]]),/CATALOG_PART_INVALID/);
  await rpc('stage_public_catalog_part',[version,0,parts[0]]);
  assert.equal((await rpc('stage_public_catalog_part',[version,0,parts[0]])).replayed,true);
  await assert.rejects(()=>rpc('finish_public_catalog',[version]),/CATALOG_PARTS_MISSING/);
  // The previously deployed website can publish while the next catalog is partial.
  assert.equal((await send(prior,make('舊站於準備期間投稿'))).added,1);
  await rpc('stage_public_catalog_part',[version,1,parts[1]]);
  assert.equal((await rpc('finish_public_catalog',[version])).records,2);
  assert.equal((await rpc('finish_public_catalog',[version])).ready,true);
  assert.equal((await send(version,newQuestion)).duplicates,1);
  assert.equal((await send(version,{...newQuestion,correct_answer:'乙'})).review,1);
  assert.equal((await send(prior,make('發布失敗後舊站仍能投稿'))).added,1);
  // Exercise the real upload client through the database RPCs, including all 3310 variants.
  const next='c'.repeat(64),fullParts=makeParts(catalog.rows);
  await rpc('begin_public_catalog',[next,fullParts.map(hash),catalog.rows.length]);
  for(let i=0;i<fullParts.length;i++)await rpc('stage_public_catalog_part',[next,i,fullParts[i]]);
  const ready=await rpc('finish_public_catalog',[next]);assert.equal(ready.input_count,catalog.rows.length);
  const read=revision=>db.query('select subject_id,unit_id,source_key,signature,stem_key,structure_key from public.public_catalog_entries where catalog_revision=$1 order by subject_id,source_key,signature',[revision]).then(r=>r.rows);
  assert.deepEqual(await read(next),await read(prior));
  // Real client: transient retry, missing key, no payload/key logging, and current revision reuse.
  const logs=[],calls=[];let failed=false;
  const fetcher=async(url,options)=>{
   const name=url.split('/').at(-1);calls.push(name);
   if(!failed){failed=true;return new Response('{}',{status:503});}
   return Response.json(await rpc(name,Object.values(JSON.parse(options.body))));
  };
  const secret='sb_secret_test-private-not-a-real-key';
  const result=await syncCatalog({root,env:{CATALOG_SYNC_SECRET:secret},fetcher,sleep:async()=>{},log:x=>logs.push(x)});
  assert.equal(result.reused,true);assert.equal(calls.length,2);assert.ok(!logs.join('').includes(secret));
  const uploaded='d'.repeat(64);let disconnected=false;const uploadCalls=[];
  const uploadFetcher=async(url,options)=>{
   const name=url.split('/').at(-1),args=JSON.parse(options.body);uploadCalls.push(name);
   assert.equal(options.headers.apikey,secret);assert.equal(options.headers.Authorization,undefined);
   args.p_revision=uploaded;
   const response=await rpc(name,Object.values(args));
   // The server committed a part, but the response was lost. Client retries safely.
   if(name==='stage_public_catalog_part'&&!disconnected){disconnected=true;throw Error('connection lost '+secret);}
   if(response.revision===uploaded)response.revision=prior;
   return Response.json(response);
  };
  const uploadedResult=await syncCatalog({root,env:{CATALOG_SYNC_SECRET:secret},fetcher:uploadFetcher,sleep:async()=>{},log:x=>logs.push(x)});
  assert.equal(uploadedResult.ready,true);assert.ok(disconnected);
  assert.equal(uploadCalls.filter(x=>x==='stage_public_catalog_part').length,fullParts.length+1);
  assert.deepEqual(await read(uploaded),await read(prior));
  const repeatCalls=[];
  await syncCatalog({root,env:{CATALOG_SYNC_SECRET:secret},fetcher:async(...args)=>{repeatCalls.push(args[0]);return uploadFetcher(...args);},log:x=>logs.push(x)});
  assert.equal(repeatCalls.length,1);assert.ok(!logs.join('').includes(secret));
  await assert.rejects(()=>syncCatalog({root,env:{},fetcher}),/CATALOG_SYNC_SECRET_MISSING/);
  await assert.rejects(()=>syncCatalog({root,env:{CATALOG_SYNC_SECRET:secret},fetcher:async()=>new Response(secret,{status:401})}),error=>!error.message.includes(secret)&&/HTTP 401/.test(error.message));
  // The deploy gate never invokes Wrangler if sync or validation fails.
  const order=[];
  await assert.rejects(()=>deploy({root,run:file=>order.push(file),sync:async()=>{throw Error('CATALOG_RPC_FAILED');}}),/CATALOG_RPC_FAILED/);
  assert.deepEqual(order,['tests/deployment.cjs']);order.length=0;
  await deploy({root,run:file=>order.push(file),sync:async()=>order.push('sync')});
  assert.deepEqual(order,['tests/deployment.cjs','sync','node_modules/wrangler/bin/wrangler.js']);
  assert.equal((await rpc('public_catalog_status',[prior])).ready,true);
  assert.equal((await db.query('select count(*)::int n from public.public_contributed_questions')).rows[0].n,2);
  console.log('PASS catalog sync: legacy bridge, service-only access, immutable manifests, verified/retry-safe chunks, incomplete version blocked, old/new coexist, all real catalog hashes equivalent, safe logs, deployment gated on sync');
 }finally{await db.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
