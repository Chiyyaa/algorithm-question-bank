const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{
 const worker=(await import(require('node:url').pathToFileURL(path.join(root,'worker/submissions.js')).href)).default;
 const logs=[],original=console.log;console.log=message=>logs.push(typeof message==='string'?message:JSON.stringify(message));
 try{
 const origin='https://bank.test',q={question:'公開測試題',type:'choice',options:['A. 甲','B. 乙'],correct_answer:'甲',source_type:'單選'};
 let mode='ok',calls=[];
 const env={ASSETS:{fetch:async()=>Response.json({contributionCatalogRevision:'b'.repeat(64)})},SUBMISSION_ENABLED:'true',ACCOUNT_SYSTEM_ENABLED:'true',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'SERVER-SECRET-DO-NOT-LOG',TURNSTILE_SECRET_KEY:'TURNSTILE-SECRET-DO-NOT-LOG',TURNSTILE_SITE_KEY:'public-sitekey',__fetch:async(url,options)=>{calls.push({url,options});if(url.endsWith('/auth/v1/user'))return Response.json({id:'11111111-1111-4111-8111-111111111111'});if(url.includes('/collaboration_members'))return Response.json(url.includes('active=eq.false')?[]:[{user_id:'11111111-1111-4111-8111-111111111111',role:'contributor',active:true}]);if(url.includes('/site_blocks'))return Response.json([]);if(url.includes('siteverify'))return Response.json({success:mode!=='proof',hostname:mode==='hostname'?'evil.test':'bank.test',action:mode==='action'?'other':'question-contribution'});if(mode==='network')throw new TypeError('network failed');if(mode==='rate')return Response.json({message:'CONTRIBUTION_LIMIT'},{status:400});return Response.json({request_id:'00000000-0000-4000-8000-000000000001',added:1,duplicates:0,review:0,question_ids:[1000000000],history_pruned:51});}};
 const body={requestId:'00000000-0000-4000-8000-000000000001',subject:'os',unit:'u9',questions:[q],token:'PRIVATE-TOKEN-DO-NOT-LOG'};
 const request=(data=body,headers={})=>new Request(origin+'/api/contributions/submit',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.4',Authorization:'Bearer FIXTURE-ACCESS',...headers},body:typeof data==='string'?data:JSON.stringify(data)});
 const send=(data,headers)=>worker.fetch(request(data,headers),env);
 assert.equal((await worker.fetch(new Request(origin+'/api/contributions/config'),{...env,SUBMISSION_ENABLED:'false'})).status,200);
 assert.equal((await worker.fetch(request(),{...env,SUBMISSION_ENABLED:'false'})).status,503);
 assert.equal((await send(body,{Origin:'https://evil.test'})).status,403);assert.equal(calls.length,0);
 assert.equal((await send('{broken')).status,400);assert.equal((await send({...body,questions:[{...q,correct_answer:'丙'}]})).status,400);assert.equal(calls.length,0);
 assert.equal((await send({...body,questions:Array(101).fill(q)})).status,400);
 assert.equal((await send('x'.repeat(600001))).status,413);
 for(const failure of ['proof','hostname','action']){mode=failure;calls=[];assert.equal((await send()).status,403);assert.equal(calls.filter(c=>c.url.includes('siteverify')).length,1);}
 mode='ok';calls=[];const response=await send();assert.equal(response.status,200);assert.equal((await response.json()).history_pruned,51);assert.equal(calls.filter(c=>c.url.includes('siteverify')||c.url.includes('submit_public_contribution')).length,2);
 const rpcCall=calls.find(c=>c.url.includes('submit_public_contribution'));const rpc=JSON.parse(rpcCall.options.body);assert.equal(rpc.p_client_hash.length,64);assert.notEqual(rpc.p_client_hash,'192.0.2.4');assert.equal(rpcCall.options.headers.apikey,env.SUPABASE_SECRET_KEY);
 mode='rate';assert.equal((await send()).status,429);mode='network';assert.equal((await send()).status,503);
 assert.equal((await worker.fetch(new Request(origin+'/unknown'),env)).status,404);
 assert.equal((await worker.fetch(new Request(origin+'/api/contributions/submit'),env)).status,405);
 assert.ok(logs.some(l=>l.includes('historyPruned')));
 for(const secret of [env.SUPABASE_SECRET_KEY,env.TURNSTILE_SECRET_KEY,body.token,'192.0.2.4',q.question])assert.ok(!logs.join('').includes(secret),secret);
 }finally{console.log=original;}
 console.log('PASS Worker: origin, bounded stream, strict content, server Turnstile hostname/action, rate limits, service-only RPC, failure status, structured non-sensitive dashboard logs');
})().catch(e=>{console.error(e);process.exitCode=1});
