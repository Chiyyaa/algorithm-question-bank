const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),out=path.join(root,'dist');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function fixture(rows){return {q:rows.map((q,i)=>'<div class="question-block"><p class="question-text">題目 '+(i+1)+'. '+esc(q.question)+'</p>'+q.options.map((o,j)=>'<label><input type="radio" name="answers['+(9000+i)+']" value="'+j+'">'+esc(o)+'</label>').join('')+'</div>').join(''),a:rows.map(q=>'<div class="question-result"><p>題目：'+esc(q.question)+'</p><p>你的答案：這不是標準答案</p><p>正確答案：'+esc(q.correct_answer)+'</p></div>').join('')};}
(async()=>{const db=new PGlite();let browser,server,origin;try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated;`);
 for(const f of ['schema.sql','migrations/20261017-collaboration-formats-units.sql','migrations/20261030-question-replacement.sql','migrations/20261201-public-contributions.sql'])await db.exec(fs.readFileSync(path.join(root,'backend',f),'utf8'));
 await db.exec(fs.readFileSync(path.join(root,'work/public-contribution-setup/catalog.sql'),'utf8'));
 await db.exec(fs.readFileSync(path.join(root,'backend/migrations/20261206-versioned-contribution-catalog.sql'),'utf8'));
 const worker=(await import(require('node:url').pathToFileURL(path.join(root,'worker/submissions.js')).href)).default;
 let submissions=0;
 const env={ASSETS:{fetch:async()=>Response.json(JSON.parse(fs.readFileSync(path.join(out,'deployment.json'))))},SUBMISSION_ENABLED:'true',ACCOUNT_SYSTEM_ENABLED:'true',ACCOUNT_RATE:{limit:async()=>({success:true})},PUBLIC_READ_RATE:{limit:async()=>({success:true})},SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'isolated-test-secret',TURNSTILE_SITE_KEY:'fixture-sitekey',TURNSTILE_SECRET_KEY:'fixture-secret',__fetch:async(url,options)=>{
  const u=new URL(url),member={user_id:'11111111-1111-4111-8111-111111111111',username:'collaborator',display_name:'測試協作者',role:'contributor',active:true,email:'fixture@example.com'};
  if(u.pathname==='/auth/v1/token')return Response.json({access_token:'fixture-access',refresh_token:'fixture-refresh',user:{id:member.user_id}});
  if(u.pathname==='/auth/v1/user')return Response.json({id:member.user_id});
  if(u.pathname.endsWith('collaboration_members'))return Response.json(u.searchParams.get('active')==='eq.false'?[]:[member]);
  if(u.pathname.endsWith('site_blocks')||u.pathname.endsWith('question_replacements'))return Response.json([]);
  if(u.pathname.endsWith('public_question_feed_counts'))return Response.json((await db.query('select * from public.public_question_feed_counts()')).rows);
  if(u.pathname.endsWith('published_question_feed'))return Response.json((await db.query('select * from public.published_question_feed where subject_id=$1 and unit_id=$2 and visible order by id limit 500 offset $3',[u.searchParams.get('subject_id').slice(3),u.searchParams.get('unit_id').slice(3),Number(u.searchParams.get('offset')||0)])).rows);
  if(url.includes('siteverify'))return Response.json({success:true,hostname:'127.0.0.1',action:'question-contribution'});
  const b=JSON.parse(options.body);try{const result=(await db.query('select public.submit_public_contribution($1,$2,$3,$4,$5,$6) result',[b.p_request_id,b.p_subject,b.p_unit,b.p_questions,b.p_client_hash,b.p_catalog_revision])).rows[0].result;return Response.json(result);}catch(e){return Response.json({message:e.message},{status:400});}
 }};
 server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://local'),pathname=u.pathname.replace(/^\/algorithm-question-bank(?=\/|$)/,'');
  if(pathname.startsWith('/api/')){let chunks=[];for await(const chunk of req)chunks.push(chunk);if(pathname.endsWith('/submit'))submissions++;const r=await worker.fetch(new Request(origin+pathname+u.search,{method:req.method,headers:{...req.headers,'CF-Connecting-IP':'127.0.0.1'},...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}),env);if(r.status>=400)console.error('FIXTURE API',pathname,r.status,await r.clone().text());res.writeHead(r.status,Object.fromEntries(r.headers));return res.end(Buffer.from(await r.arrayBuffer()));}
  if(pathname==='/js/collaboration-config.js')return res.writeHead(200,{'content-type':'text/javascript'}).end('export const collaborationConfig={enabled:true,url:"https://contrib-test.supabase.co",publishableKey:"sb_publishable_fixture"};');
  const file=path.resolve(out,'.'+pathname+(pathname.endsWith('/')?'index.html':''));if(!file.startsWith(out+path.sep))return res.writeHead(403).end();fs.readFile(file,(e,b)=>res.writeHead(e?404:200,{'content-type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.jpg':'image/jpeg'}[path.extname(file)]||'application/octet-stream'}).end(b));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'msedge',headless:true});let serial=0;
 for(const prefix of ['/','/algorithm-question-bank/'])for(const width of [1440,390]){
  const ctx=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'}),p=await ctx.newPage(),errors=[],unwanted=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin)return route.continue();
   if(url.hostname==='challenges.cloudflare.com'&&url.pathname.includes('/api.js'))return route.fulfill({contentType:'text/javascript',body:'window.turnstile={render:(selector,options)=>{window.__turnstileCallback=options.callback;setTimeout(()=>options.callback("fixture-token"),0);return "fixture-widget";},remove:()=>{},reset:()=>{window.__challengeResets=(window.__challengeResets||0)+1;setTimeout(()=>window.__turnstileCallback?.("fixture-token"),0);}};'});
   if(url.hostname!=='contrib-test.supabase.co'){unwanted.push(url.href);return route.abort();}
   let data=[];if(url.pathname==='/rest/v1/rpc/public_question_feed_counts')data=(await db.query('select * from public.public_question_feed_counts()')).rows;
   else if(url.pathname==='/rest/v1/published_question_feed'){
    const subject=(url.searchParams.get('subject_id')||'').replace(/^eq\./,''),unit=(url.searchParams.get('unit_id')||'').replace(/^eq\./,'');data=(await db.query('select * from public.published_question_feed where subject_id=$1 and unit_id=$2 and visible order by id',[subject,unit])).rows;
   }else if(!['/rest/v1/question_replacements','/rest/v1/rpc/published_question_counts'].includes(url.pathname))throw Error('Unexpected mock path '+url.pathname);
   return route.fulfill({json:data});
  });
  await p.goto(origin+prefix+'BeMYaeweareaespa/');assert.equal((await p.locator('.home-contribution-link').innerText()).replace(/\s+/g,' '),'題庫投稿 ↗');await p.locator('.home-contribution-link').click();await p.locator('#portalAccount').fill('collaborator');await p.locator('#portalPassword').fill('fixture-password');await p.locator('#portalLoginForm button').click();await p.locator('#portalWorkspace').waitFor();await p.locator('#analyzeFiles').waitFor();
  async function files(q,a){await p.locator('#questionFile').setInputFiles({name:'questions.html',mimeType:'text/html',buffer:Buffer.from(q)});await p.locator('#answerFile').setInputFiles({name:'answers.html',mimeType:'text/html',buffer:Buffer.from(a)});await p.locator('#analyzeFiles').click();}
  for(const [subject,unit] of [['os','u9'],['algorithm','u8']]){
   const built=JSON.parse(fs.readFileSync(path.join(out,'data',subject+'-'+unit+'.json'))).filter(q=>q.source_type==='單選').slice(0,2);
   const fresh={question:'公開投稿離線測試新題 '+(++serial),type:'choice',options:['A. 正確內容','B. 錯誤內容'],correct_answer:'正確內容'};
   const f=fixture([...built,fresh]);await files(f.q,f.a);try{await p.locator('#submissionPreview').waitFor({timeout:12000});}catch(e){console.error('UI diagnostic',await p.locator('#contributionStatus').innerText(),errors);throw e;}
   assert.equal(await p.locator('#contributionSubject').inputValue(),subject);assert.equal(await p.locator('#contributionUnit').inputValue(),unit);
   assert.equal(await p.locator('#submissionList > li').count(),1);assert.match(await p.locator('#submissionSummary').innerText(),/已收錄／本批重複 2 題/);
   assert.equal(await p.locator('#publishContribution').isDisabled(),true);await p.locator('#confirmPublication').check();await p.waitForFunction(()=>!document.getElementById('publishContribution').disabled);
   if(process.env.CONTRIBUTION_SCREENSHOT_DIR&&prefix==='/'&&subject==='os'){const target=path.resolve(process.env.CONTRIBUTION_SCREENSHOT_DIR);fs.mkdirSync(target,{recursive:true});await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:path.join(target,'contribution-'+width+'.png')});}
   if(prefix==='/'&&width===1440&&subject==='os'){
    await p.route(origin+prefix+'api/contributions/submit',route=>route.fulfill({status:503,json:{error:'投稿未完成，請保留檔案後稍後重試。'}}),{times:1});
    await p.locator('#publishContribution').click();await p.locator('#publicationStatus').filter({hasText:'投稿未完成'}).waitFor();
    assert.equal(await p.evaluate(()=>window.__challengeResets||0),0);assert.equal(await p.locator('#publishContribution').isDisabled(),true);
    await p.getByRole('button',{name:'重新驗證',exact:true}).click();await p.waitForFunction(()=>!document.getElementById('publishContribution').disabled);
    assert.equal(await p.evaluate(()=>window.__challengeResets),1);
   }
   const resetsBeforeSuccess=await p.evaluate(()=>window.__challengeResets||0);
   await p.locator('#publishContribution').click();await p.locator('#receiptSummary').filter({hasText:'新增 1 題'}).waitFor();assert.equal(await p.locator('#publishedQuestionLinks a').count(),1);assert.equal(await p.evaluate(()=>window.__challengeResets||0),resetsBeforeSuccess);
   const id=Number((await p.locator('#publishedQuestionLinks a').getAttribute('href')).match(/question=(\d+)/)[1]);
   assert.equal((await db.query('select content from public.public_contributed_questions where id=$1',[id])).rows[0].content.correct_answer,'正確內容');
   // A repeat file now has zero uploadable rows. Duplicates are never displayed as upload cards.
   await files(f.q,f.a);await p.locator('#submissionSummary').filter({hasText:'可新增 0 題'}).waitFor();assert.equal(await p.locator('#submissionList > li').count(),0);assert.equal(await p.locator('#submissionActions').isVisible(),false);
   // Newly public complete choices are visible immediately and are available to batch lookup.
   await p.goto(origin+prefix+'?subject='+subject+'&unit='+unit+'&question='+id);await p.locator('.batch-target').waitFor();assert.match(await p.locator('.batch-target').innerText(),/友列協助題/);
   if(await p.locator('#mobileMenuBtn').getAttribute('aria-expanded')!=='true')await p.locator('#mobileMenuBtn').click();await p.locator('#batchNavBtn').click();await p.locator('#batchScope').selectOption(unit);await p.locator('#batchFile').setInputFiles({name:'lookup.html',mimeType:'text/html',buffer:Buffer.from(fixture([fresh]).q)});await p.locator('#batchCompare').click();await p.locator('[data-status="matched"]').waitFor();assert.match(await p.locator('#batchResultList').innerText(),/正確內容/);
   await p.goto(origin+prefix+'contribute.html');
  }
  const before=submissions;await files('<html><p>not a template</p></html>','<div class="question-result"><p>正確答案：甲</p></div>');await p.locator('#contributionStatus').filter({hasText:'格式不符'}).waitFor();assert.equal(await p.locator('#submissionPreview').isVisible(),false);assert.equal(submissions,before);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);assert.deepEqual(unwanted,[]);
  if(prefix==='/'&&width===1440&&process.env.CONTRIBUTION_QUESTION_SAMPLE&&process.env.CONTRIBUTION_ANSWER_SAMPLE){
   await files(fs.readFileSync(process.env.CONTRIBUTION_QUESTION_SAMPLE,'utf8'),fs.readFileSync(process.env.CONTRIBUTION_ANSWER_SAMPLE,'utf8'));await p.locator('#submissionPreview').waitFor();assert.equal(await p.locator('#contributionSubject').inputValue(),'os');assert.equal(await p.locator('#contributionUnit').inputValue(),'u9');console.log('Provided HTML pair: '+await p.locator('#submissionSummary').innerText());
  }
  console.log('PASS contribution UI '+prefix+' '+width+'px: strict pairing, auto subject/unit, hidden duplicates, authenticated collaborator publication, database receipt, immediate shared bank and batch lookup');await ctx.close();
 }
}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
