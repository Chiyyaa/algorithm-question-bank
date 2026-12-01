const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{
 const coreURI='data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(root,'js/submission-core.js'))).toString('base64');
 const code=fs.readFileSync(path.join(root,'worker/submissions.js'),'utf8').replace("'../js/submission-core.js'",JSON.stringify(coreURI));
 const worker=(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default;
 const logs=[],original=console.log;console.log=message=>logs.push(typeof message==='string'?message:JSON.stringify(message));
 try{
 const origin='https://bank.test',q={question:'公開測試題',type:'choice',options:['A. 甲','B. 乙'],correct_answer:'甲',source_type:'單選'};
 let mode='ok',calls=[];
 const env={ASSETS:{fetch:async()=>Response.json({contributionCatalogRevision:'b'.repeat(64)})},SUBMISSION_ENABLED:'true',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'SERVER-SECRET-DO-NOT-LOG',TURNSTILE_SECRET_KEY:'TURNSTILE-SECRET-DO-NOT-LOG',TURNSTILE_SITE_KEY:'public-sitekey',__fetch:async(url,options)=>{calls.push({url,options});if(url.includes('siteverify'))return Response.json({success:mode!=='proof',hostname:mode==='hostname'?'evil.test':'bank.test',action:mode==='action'?'other':'question-contribution'});if(mode==='network')throw new TypeError('network failed');if(mode==='rate')return Response.json({message:'CONTRIBUTION_LIMIT'},{status:400});return Response.json({request_id:'00000000-0000-4000-8000-000000000001',added:1,duplicates:0,review:0,question_ids:[1000000000],history_pruned:51});}};
 const body={requestId:'00000000-0000-4000-8000-000000000001',subject:'os',unit:'u9',questions:[q],token:'PRIVATE-TOKEN-DO-NOT-LOG'};
 const request=(data=body,headers={})=>new Request(origin+'/api/contributions/submit',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.4',...headers},body:typeof data==='string'?data:JSON.stringify(data)});
 const send=(data,headers)=>worker.fetch(request(data,headers),env);
 assert.equal((await worker.fetch(new Request(origin+'/api/contributions/config'),{...env,SUBMISSION_ENABLED:'false'})).status,200);
 assert.equal((await worker.fetch(request(),{...env,SUBMISSION_ENABLED:'false'})).status,503);
 assert.equal((await send(body,{Origin:'https://evil.test'})).status,403);assert.equal(calls.length,0);
 assert.equal((await send('{broken')).status,400);assert.equal((await send({...body,questions:[{...q,correct_answer:'丙'}]})).status,400);assert.equal(calls.length,0);
 assert.equal((await send({...body,questions:Array(101).fill(q)})).status,400);
 assert.equal((await send('x'.repeat(600001))).status,413);
 for(const failure of ['proof','hostname','action']){mode=failure;calls=[];assert.equal((await send()).status,403);assert.equal(calls.length,1);}
 mode='ok';calls=[];const response=await send();assert.equal(response.status,200);assert.equal((await response.json()).history_pruned,51);assert.equal(calls.length,2);
 const rpc=JSON.parse(calls[1].options.body);assert.equal(rpc.p_client_hash.length,64);assert.notEqual(rpc.p_client_hash,'192.0.2.4');assert.equal(calls[1].options.headers.apikey,env.SUPABASE_SECRET_KEY);
 mode='rate';assert.equal((await send()).status,429);mode='network';assert.equal((await send()).status,503);
 assert.equal((await worker.fetch(new Request(origin+'/unknown'),env)).status,404);
 assert.equal((await worker.fetch(new Request(origin+'/api/contributions/submit'),env)).status,405);
 assert.ok(logs.some(l=>l.includes('historyPruned')));
 for(const secret of [env.SUPABASE_SECRET_KEY,env.TURNSTILE_SECRET_KEY,body.token,'192.0.2.4',q.question])assert.ok(!logs.join('').includes(secret),secret);
 }finally{console.log=original;}
 console.log('PASS Worker: origin, bounded stream, strict content, server Turnstile hostname/action, rate limits, service-only RPC, failure status, structured non-sensitive dashboard logs');
})().catch(e=>{console.error(e);process.exitCode=1});
