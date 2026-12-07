const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist');
const hash=value=>createHash('sha256').update(value).digest('hex');
(async()=>{
 const bank=JSON.parse(fs.readFileSync(path.join(root,'data/algorithm-u10.json'))),data=JSON.parse(fs.readFileSync(path.join(root,'data/algorithm-u10-explanations.json')));
 assert.equal(hash(JSON.stringify(bank)),'8968ca87218308d9fa9642d826ccd09796b0c16fd6fa5514068ae4d8c995e069','Original questions/answers must remain unchanged');
 assert.equal(data.entries.length,60);assert.equal(new Set(data.entries.map(e=>e.id)).size,60);
 const {explanationHash}=await import('../js/explanations.js');
 for(const e of data.entries){const q=bank.find(q=>q.id===e.id);assert.equal(e.sourceId,q.source_id);assert.equal(e.questionHash,await explanationHash(q));assert.equal(hash([...(e.intro?[e.intro]:[]),...e.steps.map(s=>s.text)].join('\n')),e.sourceTextHash,'Source explanation content #'+e.id);}
 assert.equal(data.entries.filter(e=>e.steps.length>1).length,32);
 assert.deepEqual(data.entries.filter(e=>e.notice).map(e=>e.id),[23,33,35,40,45,55,60]);
 assert.deepEqual(data.entries.filter(e=>e.assumption).map(e=>e.id),[42,51,54]);
 for(const e of data.entries.filter(e=>e.table?.kind==='matrix')){
  const p=e.table.dimensions,n=p.length-1,m=Array.from({length:n},()=>Array(n).fill(null));for(let i=0;i<n;i++)m[i][i]=0;
  for(let length=2;length<=n;length++)for(let i=0;i+length<=n;i++){const j=i+length-1;m[i][j]=Math.min(...Array.from({length:j-i},(_,k)=>m[i][i+k]+m[i+k+1][j]+p[i]*p[i+k+1]*p[j+1]));}
  assert.deepEqual(e.table.rows.map(r=>r.values),m,'Independently computed matrix chain #'+e.id);
 }
 for(const id of [41,55]){
  const e=data.entries.find(e=>e.id===id),{X,Y}=e.table,c=Array.from({length:X.length+1},()=>Array(Y.length+1).fill(0));
  for(let i=1;i<=X.length;i++)for(let j=1;j<=Y.length;j++)c[i][j]=X[i-1]===Y[j-1]?c[i-1][j-1]+1:Math.max(c[i-1][j],c[i][j-1]);
  assert.deepEqual(e.table.rows.map(r=>r.values),c,'Independently computed LCS #'+id);
  let i=X.length,j=Y.length,result='';while(i&&j){if(X[i-1]===Y[j-1]){result=X[i-1]+result;i--;j--;}else if(c[i-1][j]>=c[i][j-1])i--;else j--;}
  assert.equal(result,id===41?'BCBA':'BAZD');
 }
 const weights=[4,5,2,1,6],values=[4500,5700,2250,1100,6700],v=Array.from({length:6},()=>Array(9).fill(0));
 for(let i=1;i<=5;i++)for(let c=0;c<=8;c++)v[i][c]=Math.max(v[i-1][c],c>=weights[i-1]?v[i-1][c-weights[i-1]]+values[i-1]:0);
 assert.deepEqual(data.entries.find(e=>e.id===48).table.rows.map(r=>r.values),v);assert.equal(v[5][8],9050);
 // Brute-force the four assembly datasets independently of the provided derivation.
 for(const [a,b,entry,exit,t1,t2,expected] of [
  [[7,9,3,4,8,4],[8,5,6,4,5,7],[2,4],[3,2],[2,3,1,3,4],[2,1,2,2,1],38],
  [[5,8,4,7],[7,3,9,4],[3,2],[2,4],[4,2,3],[2,5,1],29],
  [[6,3,8,2],[4,7,2,6],[2,3],[4,2],[2,4,3],[3,1,5],24],
  [[4,2,6,3],[2,7,1,5],[2,3],[3,2],[3,1,4],[2,5,2],17]
 ]){let best=Infinity;for(let mask=0;mask<2**a.length;mask++){let line=mask&1,cost=entry[line];for(let j=0;j<a.length;j++){const next=mask>>j&1;if(j&&next!==line)cost+=(line?t2:t1)[j-1];line=next;cost+=(line?b:a)[j];}best=Math.min(best,cost+exit[line]);}assert.equal(best,expected);}
 console.log('PASS explanation data: all 60 content-bound entries, source text preserved, 32 stepped derivations, 7 answer warnings, 3 coordinate assumptions; independent matrix/LCS/knapsack/assembly calculations; original bank unchanged');
 if(process.argv.includes('--data-only'))return;
 const {chromium}=require('playwright');let browser;
 const server=http.createServer((req,res)=>{let route=new URL(req.url,'http://local').pathname.replace(/^\/algorithm-question-bank(?=\/|$)/,'');if(route==='/__explanation-harness.html')return res.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><html><body></body></html>');if(route==='/js/collaboration-config.js')return res.writeHead(200,{'content-type':'text/javascript'}).end('export const collaborationConfig={enabled:false};');if(route.endsWith('/'))route+='index.html';const file=path.resolve(dist,'.'+route);if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();fs.readFile(file,(error,bytes)=>res.writeHead(error?404:200,{'content-type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'}[path.extname(file)]||'application/octet-stream'}).end(bytes));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 try{browser=await chromium.launch({channel:'msedge',headless:true});
 for(const prefix of ['/','/algorithm-question-bank/'])for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:950},reducedMotion:'reduce'}),page=await context.newPage(),errors=[];let loads=0;
  page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  page.on('request',r=>{if(r.url().includes('algorithm-u10-explanations.json'))loads++;});
  await context.addInitScript(()=>localStorage.setItem('question_bank_answers_shown_v1','true'));
  const go=async(unit='u10',id=1,subject='algorithm')=>{await page.goto(origin+prefix+(subject==='algorithm'?'algorithm-Karina/':'os-Ningning/')+'?unit='+unit+'&question='+id);await page.locator('.question-card').first().waitFor();if(width<850&&await page.locator('#mobileMenuBtn').getAttribute('aria-expanded')==='true')await page.locator('#mobileMenuBtn').click();};
  await go('u9');assert.equal(await page.locator('[data-toggle-explanation]').count(),0);assert.equal(loads,0);
  await go();const one=page.locator('.question-card[data-id="1"]'),two=page.locator('.question-card[data-id="2"]');
  assert.equal(await page.locator('[data-toggle-explanation]').count(),25);assert.equal(loads,0);
  assert.equal(await one.locator('[data-toggle-explanation]').getAttribute('aria-expanded'),'false');assert.equal(await one.locator('.answer.show').count(),1);assert.equal(await one.locator('.question-explanation').isVisible(),false);
  await one.locator('[data-toggle-explanation]').click();await one.locator('.question-explanation h3').waitFor();assert.equal(await one.locator('.explanation-controls').count(),0);assert.match(await one.locator('.question-explanation').innerText(),/最佳子結構/);
  await one.locator('[data-toggle-answer]').click();assert.equal(await one.locator('.answer.show').count(),0);assert.equal(await one.locator('.question-explanation').isVisible(),true);
  await page.locator('#showAllBtn').click();assert.equal(await one.locator('.question-explanation').isVisible(),true);await page.locator('#hideAllBtn').click();assert.equal(await one.locator('.question-explanation').isVisible(),true);assert.equal(await one.locator('.answer.show').count(),0);
  await two.locator('[data-toggle-explanation]').click();await two.locator('[data-explanation-action="next"]').waitFor();assert.equal(await two.locator('[data-explanation-action="previous"]').isDisabled(),true);
  const start=await two.locator('.explanation-progress').innerText();await two.locator('[data-explanation-action="next"]').click();assert.notEqual(await two.locator('.explanation-progress').innerText(),start);
  for(let i=0;i<10&&await two.locator('[data-explanation-action="next"]').isEnabled();i++)await two.locator('[data-explanation-action="next"]').click();assert.equal(await two.locator('[data-explanation-action="next"]').isDisabled(),true);
  await two.locator('[data-explanation-action="restart"]').click();assert.equal(await two.locator('.explanation-progress').innerText(),start);
  await two.locator('[data-toggle-explanation]').click();assert.equal(await two.locator('.question-explanation').isVisible(),false);assert.equal(await one.locator('.question-explanation').isVisible(),true);assert.equal(loads,1);
  const matrix=page.locator('.question-card[data-id="22"]');await matrix.locator('[data-toggle-explanation]').click();await matrix.locator('.explanation-table').waitFor();const firstCells=await matrix.locator('td [aria-label="尚未推導"]').count();await matrix.locator('[data-explanation-action="next"]').click();assert.ok(await matrix.locator('td [aria-label="尚未推導"]').count()<firstCells);
  const oldTheme=await page.locator('body').getAttribute('data-theme'),oldBackground=await matrix.locator('.question-explanation').evaluate(el=>getComputedStyle(el).backgroundColor);await page.locator('.study-theme-toggle').click();assert.notEqual(await page.locator('body').getAttribute('data-theme'),oldTheme);assert.notEqual(await matrix.locator('.question-explanation').evaluate(el=>getComputedStyle(el).backgroundColor),oldBackground);
  if(prefix==='/'&&width===1440){fs.mkdirSync(path.join(root,'tests/artifacts'),{recursive:true});await matrix.screenshot({path:path.join(root,'tests/artifacts/explanations-u10-desktop.png')});}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await go('u10',45);const warning=page.locator('.question-card[data-id="45"]');await warning.locator('[data-toggle-explanation]').click();await warning.locator('.explanation-notice').waitFor();assert.match(await warning.locator('.explanation-notice').innerText(),/22/);assert.match(await warning.locator('.explanation-notice').innerText(),/24/);assert.match(await warning.locator('.answer-content').innerText(),/22/);
  await go('u8',1,'os');assert.equal(await page.locator('[data-toggle-explanation]').count(),0);
  assert.deepEqual(errors,[]);await context.close();console.log('PASS explanation UI '+prefix+' '+width+'px: lazy load, default closed, answer independence, per-question steps/reset, incremental table, preserved conflicting answer, other subjects unaffected');
 }
 // Failed download must be retryable; content drift must never receive the old explanation.
 const context=await browser.newContext({viewport:{width:1440,height:950}}),page=await context.newPage();let fail=true;
 await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 await page.route('**/data/algorithm-u10-explanations.json',route=>fail?route.fulfill({status:503,body:'unavailable'}):route.continue());
 await page.goto(origin+'/algorithm-Karina/?unit=u10');const card=page.locator('.question-card[data-id="2"]');await card.locator('[data-toggle-explanation]').click();await card.locator('[data-explanation-action="retry"]').waitFor();fail=false;await card.locator('[data-explanation-action="retry"]').click();await card.locator('.explanation-controls').waitFor();
 await page.route('**/data/algorithm-u10.json',route=>route.fulfill({json:bank.map(q=>q.id===2?{...q,question:q.question+'已更新'}:q)}));await page.reload();await card.locator('[data-toggle-explanation]').click();await card.locator('.question-explanation').getByText('這題內容已有變更，尚無相符的解析，請先核對題目版本。').waitFor();assert.equal(await card.locator('.explanation-controls').count(),0);
 await page.goto(origin+'/__explanation-harness.html');const raceErrors=[];page.on('pageerror',e=>raceErrors.push(e.message));
  const raceResult=await page.evaluate(async({q,data})=>{
   const {createExplanationController}=await import('/js/explanations.js');
   const host=document.createElement('div');document.body.replaceChildren(host);
   const card=()=>'<article class="question-card" data-id="2"><button data-toggle-answer="2">顯示答案</button><div class="answer"></div></article>';
   host.innerHTML=card();let release;const gate=new Promise(resolve=>release=resolve);
   const controller=createExplanationController(host,{fetcher:async()=>{await gate;return Response.json(data);}});
   controller.mount({subject:'algorithm',unit:'u10',rows:[q]});host.querySelector('[data-toggle-explanation]').click();
   host.innerHTML=card();controller.mount({subject:'algorithm',unit:'u10',rows:[{...q,replacement_question:true}]});release();
   await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
   const replaced=host.querySelectorAll('[data-toggle-explanation]').length===0;
   controller.reset();host.innerHTML=card();controller.mount({subject:'os',unit:'u10',rows:[q]});
   return replaced&&host.querySelectorAll('[data-toggle-explanation]').length===0;
  },{q:bank[1],data});assert.equal(raceResult,true);assert.deepEqual(raceErrors,[]);
  await context.close();console.log('PASS explanation failure isolation: explicit retry, changed question rejected, pending download cannot repaint replacement/other subject');
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
