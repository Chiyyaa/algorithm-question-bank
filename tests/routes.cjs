// Routes, classification boundaries and bank layout; production backend stays disabled.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.jpg':'image/jpeg'};
const server=http.createServer((req,res)=>{let route=new URL(req.url,'http://local').pathname.replace(/^\/algorithm-question-bank(?=\/|$)/,'');if(route==='/js/collaboration-config.js')return res.writeHead(200,{'content-type':'text/javascript'}).end('export const collaborationConfig={enabled:false};');const file=path.resolve(root,'.'+route+(route.endsWith('/')?'index.html':''));if(!file.startsWith(root+path.sep))return res.writeHead(403).end();fs.readFile(file,(e,b)=>{if(e)return res.writeHead(404).end();res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream'}).end(b);});});
(async()=>{let browser;try{
const core=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(root,'js/utils.js'))).toString('base64'));
for(const [subject,old,newer] of [['os','u6','u7'],['algorithm','u7','u8']]){
 for(const unit of [newer,'u10','u100']){
 assert.equal(core.questionDisplayType({type:'choice',source_type:'單選'},subject,unit),'single_choice');
 assert.equal(core.questionDisplayType({type:'choice',source_type:'多選'},subject,unit),'multiple_choice');
 assert.equal(core.questionDisplayType({type:'choice',source_type:'單選 多選'},subject,unit),'choice');
 assert.equal(core.questionDisplayType({type:'disputed',source_type:'單選'},subject,unit),'disputed');
 assert.equal(core.questionDisplayType({type:'choice',options_status:'complete',options:['A. one','B. two'],correct_answer:'one\ntwo'},subject,unit),'multiple_choice');
 assert.equal(core.questionDisplayType({type:'choice',options_status:'complete',options:['A. one','B. two'],correct_answer:'unknown'},subject,unit),'choice');
 }
 assert.equal(core.questionDisplayType({type:'choice',source_type:'多選'},subject,old),'choice');
}
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
browser=await chromium.launch({channel:'msedge',headless:true});
for(const prefix of ['/','/algorithm-question-bank/'])for(const width of [1440,390]){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],bad=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await page.goto(origin+prefix);await page.waitForURL('**/BeMYaeweareaespa/');
 assert.ok((await page.locator('link[rel="icon"]').getAttribute('href')).includes('site-icon.jpg'));
 for(const retired of ['data/os-treasure.json','images/os-treasure-19dbd3095c04.png','images/os-treasure-22bb3cb2a6ea.jpg','images/os-treasure-4a4a45a0f243.png','images/os-treasure-8adc650e182b.png','images/os-treasure-a80dbe4a672f.png'])assert.equal((await fetch(origin+prefix+retired)).status,404);
 await page.locator('#osSubjectBtn').click();await page.waitForURL('**/os-Ningning/?unit=u8');await page.locator('.question-card').first().waitFor();assert.equal(await page.locator('#practiceUnit').inputValue(),'u8');
 assert.equal(await page.locator('#sidebarHomeLink').isVisible(),true);await page.locator('#mobileMenuBtn').click();assert.equal(await page.locator('#sidebarHomeLink').isVisible(),false);await page.locator('#mobileMenuBtn').click();assert.equal(await page.locator('#sidebarHomeLink').isVisible(),true);
 await page.locator('[data-panel="units"]').click();assert.equal(await page.locator('[data-unit="treasure"]').count(),0);assert.equal(await page.locator('#batchScope option[value="treasure"]').count(),0);
 if(await page.locator('#mobileMenuBtn').getAttribute('aria-expanded')!=='true')await page.locator('#mobileMenuBtn').click();await page.locator('#sidebarHomeLink').click();await page.waitForURL('**/BeMYaeweareaespa/');
 assert.equal(await page.locator('#examBattleLink').getAttribute('href'),'./exam-battle.html');
 if(width>=951){const positions=await page.locator('#examBattleLink,#englishSubjectLink').evaluateAll(es=>es.map(e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y};}));assert.ok(positions[0].x<positions[1].x);assert.ok(Math.abs(positions[0].y-positions[1].y)<1);}
 if(process.env.EXAM_SCREENSHOT_DIR&&prefix==='/'){fs.mkdirSync(process.env.EXAM_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.EXAM_SCREENSHOT_DIR,'考科對戰_首頁_'+width+'.png'),fullPage:true});}
 assert.equal(await page.locator('#englishSubjectLink').getAttribute('href'),null);assert.equal(await page.locator('#englishSubjectLink').isDisabled(),true);
 await page.locator('#algorithmSubjectBtn').click();await page.locator('.question-card').first().waitFor();assert.ok(page.url().includes(prefix+'algorithm-Karina/?unit=u10'));
 await page.reload();await page.locator('.question-card').first().waitFor();
 if(await page.locator('#mobileMenuBtn').getAttribute('aria-expanded')==='true')await page.locator('#mobileMenuBtn').click();
 assert.equal(await page.locator('#bankHeading').innerText(),'題庫搜尋');
 const toolbar=page.locator('#panel-bank .toolbar');assert.equal(await toolbar.evaluate(e=>getComputedStyle(e).position),'static');
 const heading=await page.locator('#currentUnitLabel').boundingBox();assert.ok(heading.y>=40&&heading.y<100,JSON.stringify(heading));
 const top=(await toolbar.boundingBox()).y;await page.evaluate(()=>scrollTo(0,600));await page.waitForFunction(()=>scrollY>=590);assert.ok((await toolbar.boundingBox()).y<top-500);await page.evaluate(()=>scrollTo(0,0));
 for(const [subject,route,units] of [['algorithm','algorithm-Karina',['u7','u8','u9']],['os','os-Ningning',['u6','u7','u8','u9']]])for(const unit of units){
 await page.goto(origin+prefix+route+'/?unit='+unit);await page.locator('.question-card').first().waitFor();
 const topics=subject==='os'?{u7:'程序同步',u8:'死結',u9:'主記憶體管理'}:{u7:'選擇問題與順序統計',u8:'基本資料結構',u9:'雜湊表'};
 const contextLabel=(subject==='os'?'作業系統':'演算法')+'｜'+unit.toUpperCase();assert.equal(await page.locator('#currentUnitLabel').textContent(),contextLabel+(topics[unit]?' · '+topics[unit]:''));
 for(const [id,title] of Object.entries(topics))assert.equal(await page.locator('[data-unit="'+id+'"] .unit-card-topic').textContent(),title);assert.equal(await page.locator('[data-unit="u2-u6"] .unit-card-topic').count(),0);
 const offsets=await page.locator('.unit-card').evaluateAll(cards=>cards.map(card=>{const top=card.getBoundingClientRect().top;return {count:card.querySelector('.unit-card-count').getBoundingClientRect().top-top,action:card.querySelector('.unit-card-action').getBoundingClientRect().top-top};}));assert.ok(Math.max(...offsets.map(x=>x.count))-Math.min(...offsets.map(x=>x.count))<1);assert.ok(Math.max(...offsets.map(x=>x.action))-Math.min(...offsets.map(x=>x.action))<1);

 const expectedSchedule=subject==='algorithm'?['星期五12:00–17:00','星期五18:00–23:00','星期六13:00–18:00']:['星期一18:00–23:00','星期二18:00–23:00','星期六18:00–23:00'];
 assert.equal(await page.locator('#sidebarScheduleHeading').textContent(),(subject==='algorithm'?'演算法':'作業系統')+'時間表');assert.deepEqual(await page.locator('#sidebarSchedule tr').allTextContents(),expectedSchedule);assert.equal(await page.locator('#duelNavBtn').count(),0);assert.equal(await page.locator('#sidebar a[href="./collaborate.html"]').count(),0);
 if(await page.locator('#mobileMenuBtn').getAttribute('aria-expanded')==='true')await page.locator('#mobileMenuBtn').click();
 const split=core.splitChoiceUnit(subject,unit);assert.equal(await page.locator('[data-filter="single_choice"]').isVisible(),split);
 if(split){const rows=JSON.parse(fs.readFileSync(path.join(root,'data',subject+'-'+unit+'.json')));for(const type of ['single_choice','multiple_choice']){await page.locator('[data-filter="'+type+'"]').click();const count=rows.filter(q=>core.questionDisplayType(q,subject,unit)===type).length;assert.ok((await page.locator('#summary').innerText()).endsWith('/ '+count+' 題'));assert.ok((await page.locator('.question-card .badge').allTextContents()).every(t=>t===core.getTypeLabel(type)));}}
 }
 // Direct switch leads to the other subject's default bank, then browser Back restores OS U9.
 if(await page.locator('#mobileMenuBtn').getAttribute('aria-expanded')!=='true')await page.locator('#mobileMenuBtn').click();
 assert.equal(await page.locator('#switchSubjectBtn').innerText(),'切換科目（演算法）');await page.locator('#switchSubjectBtn').click();await page.waitForURL('**/algorithm-Karina/?unit=u10');await page.locator('.question-card').first().waitFor();if(width<850)assert.equal(await page.locator('#mobileMenuBtn').getAttribute('aria-expanded'),'false');
 await page.goBack();await page.waitForURL('**/os-Ningning/?unit=u9');await page.locator('.question-card').first().waitFor();
 await page.goto(origin+prefix+'?subject=os&unit=u9&question=30');await page.locator('.batch-target').waitFor();assert.ok(page.url().includes('/os-Ningning/?unit=u9&question=30'));assert.equal(await page.locator('.batch-target').getAttribute('data-id'),'30');
 await page.goto(origin+prefix+'english-Giselle/');await page.locator('#loadStatus').waitFor({state:'hidden'});assert.ok(page.url().endsWith('/english-Giselle/'));assert.equal(await page.locator('.return-home').evaluate(e=>new URL(e.href).pathname),prefix+'BeMYaeweareaespa/');
 await page.reload();await page.locator('#loadStatus').waitFor({state:'hidden'});
 const englishOpen=await page.locator('#englishMenuBtn').getAttribute('aria-expanded')==='true';assert.equal(await page.locator('#englishHomeLink').isVisible(),englishOpen);await page.locator('#englishMenuBtn').click();assert.equal(await page.locator('#englishHomeLink').isVisible(),!englishOpen);if(englishOpen)await page.locator('#englishMenuBtn').click();await page.locator('#englishHomeLink').click();await page.waitForURL('**/BeMYaeweareaespa/');
 await page.goto(origin+prefix+'?subject=os&unit=treasure&question=1');await page.waitForURL('**/os-Ningning/?unit=u8');await page.locator('.question-card').first().waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);await context.close();console.log('PASS routes/layout/classification '+prefix+' '+width+'px');
}
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1});
