// Offline recheck regressions: no production backend, personal HTML or credentials.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://local').pathname.replace(/^\/algorithm-question-bank(?=\/|$)/,'');if(u==='/js/collaboration-config.js')return res.writeHead(200,{'content-type':'text/javascript'}).end('export const collaborationConfig={enabled:false};');const file=path.resolve(root,'.'+u+(u.endsWith('/')?'index.html':''));if(!file.startsWith(root+path.sep))return res.writeHead(403).end();fs.readFile(file,(e,b)=>res.writeHead(e?404:200,{'content-type':{'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.jpg':'image/jpeg'}[path.extname(file)]||'application/octet-stream'}).end(b));});
function fixture(q,number,{wrong=false,missing=false,image=false,invalid=false}={}){
 const fill=q.type==='fill_blank',multiple=/多選|複選/.test(q.source_type),options=(q.options||[]).map(o=>o.replace(/^[A-Z][.．]\s*/,'' )).reverse();
 let question=escape(q.question),fields='';
 if(fill){const seen=new Set();question=question.replace(/\[__(\d+)__\]/g,(all,id)=>{if(seen.has(id))return all;seen.add(id);return '<input type="text" name="answers['+number+']['+id+']"'+(missing?'':' value="'+escape(wrong?'WRONG_FILL':q.correct_answer)+'"')+'>';});}
 else {const expected=q.correct_answer.split(/\r?\n/);fields=options.map((o,i)=>{let selected=expected.includes(o);if(wrong)selected=!selected;if(!multiple&&wrong)selected=i===options.findIndex(v=>!expected.includes(v));return '<label><input type="'+(multiple?'checkbox':'radio')+'" name="answers['+number+']'+(multiple?'[]':'')+'" value="'+(900-i)+'"'+(!missing&&(selected||invalid)?' checked':'')+'>'+String.fromCharCode(65+i)+'. '+escape(o)+'</label>';}).join('');}
 return '<div class="question-block"><p class="question-text">題目 '+number+'. '+question+'</p>'+(image?'<img src="https://upload-must-not-load.invalid/image">':'')+fields+'</div>';
}
(async()=>{let browser;try{
const core=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(root,'js/batch-core.js'))).toString('base64'));
for(const subject of ['algorithm','os']){
 const input={number:1,kind:'fill',stem:'X [__1__] Y [__2__]',blankCount:2,options:[],issues:[],response:{state:'saved',values:['1','2']}};
 const entry={id:1,subject,unit:'u9',type:'fill_blank',question:input.stem,options:[],correct_answer:'1/2'};
 const rows=core.compareBatchQuestions([input],core.createBatchIndex([entry]),{subject});assert.equal(core.checkBatchResponses(rows)[0].checkStatus,'correct');
 assert.equal(core.checkBatchResponses([{...rows[0],input:{...input,response:{state:'partial',values:['1','']}}}])[0].checkStatus,'unverified');
 assert.equal(core.checkBatchResponses(rows,{incomplete:true})[0].checkStatus,'unverified');
 const ambiguous={...input,stem:'X [__1__]',blankCount:1,response:{state:'saved',values:['ab']}};
 const conflicting=core.compareBatchQuestions([ambiguous],core.createBatchIndex([{...entry,question:ambiguous.stem,correct_answer:'a b'},{...entry,id:2,question:ambiguous.stem,correct_answer:'ab'}]),{subject});assert.equal(core.checkBatchResponses(conflicting)[0].checkStatus,'unverified');

 assert.notEqual(core.normalizeRecheckAnswer('O(n)'),core.normalizeRecheckAnswer('o(n)'));assert.notEqual(core.normalizeRecheckAnswer('a b'),core.normalizeRecheckAnswer('ab'));assert.equal(core.normalizeRecheckAnswer('1， 2'),core.normalizeRecheckAnswer('1,2'));
}
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;browser=await chromium.launch({channel:'msedge',headless:true});
for(const prefix of ['/','/algorithm-question-bank/'])for(const width of [1440,390]){
 const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'}),p=await ctx.newPage(),errors=[],external=[];p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',r=>{if(!r.request().url().startsWith(origin+'/')){external.push(r.request().url());return r.abort();}return r.continue();});
 for(const subject of ['algorithm','os']){
 await p.goto(origin+prefix+(subject==='os'?'os-Ningning/':'algorithm-Karina/'));await p.locator('.question-card').first().waitFor();if(await p.locator('#mobileMenuBtn').getAttribute('aria-expanded')!=='true')await p.locator('#mobileMenuBtn').click();await p.locator('#batchNavBtn').click();await p.locator('#batchRecheckTab').click();
 assert.equal(await p.locator('#batchRecheckTab').getAttribute('aria-selected'),'true');await p.locator('#batchScope').selectOption('u8');
 const data=JSON.parse(fs.readFileSync(path.join(root,'data',subject+'-u8.json'))),single=data.find(q=>q.source_type==='單選'),multi=data.find(q=>/多選|複選/.test(q.source_type)),fill=data.find(q=>q.type==='fill_blank');
 const mixed=fixture(single,7)+fixture(single,9,{wrong:true})+fixture(multi,11)+fixture(multi,13,{wrong:true})+fixture(fill,15)+fixture(fill,17,{wrong:true})+fixture(single,19,{missing:true})+fixture(single,21,{invalid:true})+fixture(single,23,{image:true})+fixture({...single,question:'UNKNOWN ZYX999 不存在題目'},25);
 async function upload(html){await p.locator('#batchFile').setInputFiles({name:'answered.html',mimeType:'text/html',buffer:Buffer.from(html)});await p.locator('#batchCompare').waitFor({state:'visible'});await p.waitForFunction(()=>!document.getElementById('batchCompare').disabled);}
 async function run(){await p.locator('#batchCompare').click();await p.locator('#batchStatus').filter({hasText:'檢查完成'}).waitFor();}
 await upload('<script>window.__injected=true</script>'+mixed);assert.equal(await p.locator('#batchPreview').isVisible(),false);await run();
 assert.deepEqual(await p.locator('#batchResultList h3').allTextContents(),['第 9 題','第 13 題','第 17 題']);assert.equal(await p.locator('#batchUnverifiedList > li').count(),4);assert.ok((await p.locator('#batchUnverifiedList').innerText()).includes('沒有讀取到已保存的作答'));assert.equal(await p.evaluate(()=>window.__injected),undefined);assert.deepEqual(external,[]);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 if(process.env.RECHECK_SCREENSHOT_DIR&&prefix==='/') {const out=path.resolve(process.env.RECHECK_SCREENSHOT_DIR);fs.mkdirSync(out,{recursive:true});await p.screenshot({path:path.join(out,'recheck-'+subject+'-'+width+'-results.png')});await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:path.join(out,'recheck-'+subject+'-'+width+'-form.png')});}

 // Original lookup mode still shows all questions and its preview, without recheck leftovers.
 await p.locator('#batchLookupTab').click();assert.equal(await p.locator('#batchPreview').isVisible(),true);await p.locator('#batchCompare').click();await p.locator('#batchResults').waitFor();assert.equal(await p.locator('#batchResultList > li').count(),10);assert.equal(await p.locator('#batchUnverified').isVisible(),false);
 await p.locator('#batchRecheckTab').click();await upload(fixture(single,1)+fixture(multi,2)+fixture(fill,3));await run();assert.equal(await p.locator('#batchResults').isVisible(),false);assert.equal(await p.locator('#batchUnverified').isVisible(),false);assert.equal(await p.locator('#batchStatus').innerText(),'檢查完成。');
 // A file lacking serialized responses must show unknowns below, never an empty success.
 await upload(fixture(single,1,{missing:true}));await run();assert.equal(await p.locator('#batchResults').isVisible(),false);assert.equal(await p.locator('#batchUnverifiedList > li').count(),1);
 // Conflicting bank answers remain unknown, including an otherwise valid saved response.
 await p.route('**/data/'+subject+'-u8.json',r=>r.fulfill({json:[...data,{...single,id:99999,correct_answer:single.options.map(o=>o.replace(/^[A-Z][.．]\s*/,'' )).find(v=>v!==single.correct_answer)}]}));await upload(fixture(single,1));await run();assert.equal(await p.locator('#batchUnverifiedList > li').count(),1);await p.unroute('**/data/'+subject+'-u8.json');
 // Partial download in all-unit mode cannot silently mark any response correct.
 await p.route('**/data/'+subject+'-u4.json',r=>r.fulfill({status:503,body:'unavailable'}));await p.locator('#batchScope').selectOption('all');await upload(fixture(single,1));await run();assert.equal(await p.locator('#batchUnverifiedList > li').count(),1);assert.match(await p.locator('#batchUnverifiedList').innerText(),/載入不完整/);await p.unroute('**/data/'+subject+'-u4.json');
 // Switching mode cancels a pending comparison without showing stale results.
 let release,started;const gate=new Promise(r=>release=r),seen=new Promise(r=>started=r);await p.locator('#batchScope').selectOption('u8');await p.route('**/data/'+subject+'-u8.json',async r=>{started();await gate;await r.continue();});await upload(fixture(single,1,{wrong:true}));await p.locator('#batchCompare').click();await seen;await p.locator('#batchLookupTab').click();release();await p.unroute('**/data/'+subject+'-u8.json');assert.equal(await p.locator('#batchResults').isVisible(),false);assert.equal(await p.locator('#batchCompare').innerText(),'批次查答案');
 await p.locator('#batchClear').click();assert.equal(await p.locator('#batchCompare').isDisabled(),true);assert.deepEqual(errors,[]);console.log('PASS recheck '+subject+' '+prefix+' '+width+'px');
 }
 if(prefix==='/'&&width===1440&&process.env.RECHECK_SAMPLE_FILES)for(const file of JSON.parse(process.env.RECHECK_SAMPLE_FILES)){
 const summary=await p.evaluate(async ({html,url})=>{const rows=(await import(url)).parseBatchHTML(html);return {questions:rows.length,saved:rows.filter(q=>q.response.state==='saved').length,missing:rows.filter(q=>q.response.state==='missing').length};},{html:fs.readFileSync(file,'utf8'),url:origin+prefix+'js/batch-import.js'});console.log('Existing source HTML response summary '+JSON.stringify(summary));}
 await ctx.close();
}
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1});
