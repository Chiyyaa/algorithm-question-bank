const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist');
(async()=>{let server,browser;try{
 server=http.createServer((req,res)=>{let p=new URL(req.url,'http://local').pathname.replace(/^\/algorithm-question-bank(?=\/|$)/,'');if(p==='/')p='/index.html';if(p==='/js/collaboration-config.js')return res.writeHead(200,{'content-type':'text/javascript'}).end('export const collaborationConfig={enabled:true,url:"https://fixture.supabase.co",publishableKey:"sb_publishable_fixture"};');const f=path.resolve(root,'.'+p);if(!f.startsWith(root+path.sep))return res.writeHead(403).end();fs.readFile(f,(e,b)=>res.writeHead(e?404:200,{'content-type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.json':'application/json'}[path.extname(f)]||'application/octet-stream'}).end(b));});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'msedge',headless:true});
 const ids={admin:'10000000-0000-4000-8000-000000000001',contributor:'10000000-0000-4000-8000-000000000002',user:'10000000-0000-4000-8000-000000000003'};
 for(const prefix of ['/','/algorithm-question-bank/'])for(const width of [1440,390,320]){
 const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage(),errors=[],posts=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));let active=null,legacyReads=true,visitorAge=0,visitorAgent='Mozilla/5.0 (Windows NT 10.0) Chrome/130.0';
 const members=Object.entries(ids).map(([role,id])=>({user_id:id,username:role,display_name:'測試'+({admin:'管理員',contributor:'協作者',user:'使用者'}[role]),role,active:true}));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.pathname.includes('/api/accounts/')){
   const name=u.pathname.split('/').at(-1),body=route.request().postDataJSON();
   if(name==='login'){active=members.find(m=>m.username===body.account);return route.fulfill({json:{access_token:active.username,refresh_token:'fixture-refresh',member:active,user:{id:active.user_id}}});}
   if(name==='me')return route.fulfill({json:{member:active}});
   if(name==='request'){posts.push({name,body});return route.fulfill({json:{ok:true,id:body.id,message:'註冊成功，使用者帳號已啟用'}});}
   if(name==='logout'){active=null;return route.fulfill({json:{ok:true}});}
   if(name==='protect-bank'){legacyReads=false;return route.fulfill({json:{ok:true}});}
   if(name==='admin')return route.fulfill({json:{legacyReadsEnabled:legacyReads,requests:[{id:'20000000-0000-4000-8000-000000000001',kind:'create',username:'new-user',display_name:'申請者',contact:'私下核對',reason:'測試申請',requested_role:'user',status:'pending',created_at:new Date().toISOString()}],members,visitors:[{ip:'192.0.2.99',user_agent:visitorAgent,user_id:ids.user,request_count:520,minute_count:140,peak_minute_count:140,last_seen:new Date(Date.now()-visitorAge).toISOString(),last_page_seen:new Date().toISOString(),first_seen:new Date().toISOString(),minute_bucket:new Date().toISOString(),last_path:'/algorithm-Karina/'}],blocks:[{id:'30000000-0000-4000-8000-000000000001',kind:'ip',ip:'192.0.2.88',reason:'測試封鎖',created_at:new Date().toISOString(),expires_at:null,revoked_at:null}],history:[],requestThreshold:120}});
   if(['block','unblock','deactivate','activate','member-password','member-role','password','review','member','request'].includes(name)){posts.push({name,body});return route.fulfill({json:{ok:true}});}
   return route.fulfill({json:{enabled:true,siteKey:'fixture'}});
  }
  if(u.hostname==='challenges.cloudflare.com')return route.fulfill({contentType:'text/javascript',body:`window.turnstile={render:(selector,options)=>{setTimeout(()=>options.callback('fixture-proof'),0);return 1;},remove:()=>{},reset:()=>{}};`});
  if(u.origin===origin)return route.continue();if(u.hostname==='fixture.supabase.co')return route.fulfill({json:{}});return route.abort();
 });
 await page.goto(origin+prefix+'contribute.html');await page.waitForURL('**/collaborate.html');assert.equal(await page.locator('#portalWorkspace').isHidden(),true);
 await page.goto(origin+prefix+'collaborate.html#portalApply');await page.locator('#accountRequestForm').waitFor();
 assert.equal(await page.locator('#requestReason').getAttribute('required'),'');assert.equal(await page.locator('#requestReason').getAttribute('placeholder'),'我是[學號]');
 await page.locator('#requestUsername').fill('new-user');await page.locator('#requestName').fill('新使用者');await page.locator('#requestPassword').fill('Signup123');await page.locator('#requestRepeatPassword').fill('different123');await page.locator('#requestReason').fill('我是[12345678]');
 await page.locator('#prepareRequest').click();await page.locator('#sendAccountRequest').waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('#sendAccountRequest').disabled);await page.locator('#sendAccountRequest').click();await page.waitForFunction(()=>document.querySelector('#portalMessage').textContent.includes('確認密碼'));assert.equal(posts.filter(p=>p.name==='request').length,0);
 await page.locator('#requestRepeatPassword').fill('Signup123');await page.locator('#prepareRequest').click();await page.waitForFunction(()=>!document.querySelector('#sendAccountRequest').disabled);await page.locator('#sendAccountRequest').click();await page.waitForFunction(()=>document.querySelector('#portalMessage').textContent.includes('已啟用'));
 assert.equal(posts.at(-1).body.reason,'我是[12345678]');assert.equal(posts.at(-1).body.password,'Signup123');assert.equal(posts.at(-1).body.role,undefined);assert.equal(await page.locator('#requestPassword').inputValue(),'');
 async function signIn(role){await page.locator('#portalAccount').fill(role);await page.locator('#portalPassword').fill('fixture-password');await page.locator('#portalLoginForm button').click();await page.locator('#portalAccountBar').waitFor();}
 await signIn('user');assert.equal(await page.locator('#portalWorkspace').isHidden(),true);assert.equal(await page.locator('#adminPageLink').isHidden(),true);assert.match(await page.locator('#portalRoleHint').innerText(),/可從首頁進入考科對戰/);await page.locator('#portalLogout').click();await page.locator('#portalLogin').waitFor();
 await signIn('contributor');await page.locator('#portalWorkspace').waitFor();assert.equal(await page.locator('#adminPageLink').isHidden(),true);await page.locator('#portalLogout').click();await page.locator('#portalLogin').waitFor();
 await signIn('admin');assert.equal(await page.locator('#adminPageLink').isVisible(),true);
 assert.equal(await page.locator('#portalAdmin').count(),0);assert.equal(await page.locator('#requestContact').count(),0);assert.equal(await page.locator('#requestRole').count(),0);assert.equal(await page.locator('#requestKind').count(),0);
 await page.locator('#adminPageLink').click();await page.locator('#adminRequests form').waitFor();assert.equal(await page.locator('#portalWorkspace').count(),0);
 async function tab(key){await page.locator('[data-tab="'+key+'"]').click();assert.equal(await page.locator('[role=tabpanel]:visible').count(),1);}
 await tab('members');await page.locator('[data-member="'+ids.user+'"]').click();assert.match(await page.locator('#memberDetail').innerText(),/測試使用者/);assert.equal(await page.locator('[data-ban-kind="account"]').count(),0);
 page.once('dialog',d=>d.accept());await page.locator('[data-status]').click();await page.waitForFunction(()=>!document.querySelector('#refreshPortalAdmin').disabled);assert.equal(posts.at(-1).name,'deactivate');
 await page.locator('[data-member-password]').click();await page.locator('#newPortalPassword').fill('12345678');await page.locator('#repeatPortalPassword').fill('12345678');await page.locator('#portalActionForm button[type=submit]').click();await page.locator('#portalActionDialog').waitFor({state:'hidden'});assert.equal(posts.at(-1).name,'member-password');assert.equal(posts.at(-1).body.password,'12345678');assert.equal(await page.locator('#newPortalPassword').inputValue(),'');
 await page.locator('#portalChangePassword').click();await page.locator('#newPortalPassword').fill('abcdefgh');await page.locator('#repeatPortalPassword').fill('abcdefgh');await page.locator('#portalActionForm button[type=submit]').click();await page.locator('#portalActionDialog').waitFor({state:'hidden'});assert.equal(posts.at(-1).name,'password');
 await tab('requests');await page.locator('[data-review] select[name=role]').selectOption('contributor');await page.locator('[data-review] input[name=password]').fill('Abcd1234');page.once('dialog',d=>d.accept());await page.locator('[data-review] button[value=approve]').click();await page.waitForFunction(()=>!document.querySelector('#refreshPortalAdmin').disabled);assert.equal(posts.at(-1).name,'review');assert.equal(posts.at(-1).body.role,'contributor');assert.equal(posts.at(-1).body.password,'Abcd1234');await page.waitForFunction(()=>document.querySelector('[data-review] input[name=password]').value==='');
 await tab('visitors');await page.locator('#adminVisitors .frequency-warning').waitFor();assert.match(await page.locator('#adminVisitors').innerText(),/⚠ 請求頻繁，請檢查/);assert.match(await page.locator('.visitor-device-summary').innerText(),/電腦 · Windows/);assert.match(await page.locator('.visitor-device-summary').innerText(),/瀏覽器\s+Chrome/);
 const deviceCases=[
  ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1','平板 · iPadOS','Safari'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/130.0 Mobile/15E148 Safari/604.1','手機 · iOS','Chrome'],
  ['Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36 SamsungBrowser/26.0','手機 · Android','Samsung Internet'],
  ['Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36 Edg/130.0','電腦 · Windows','Microsoft Edge'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Version/18.0 Safari/605.1.15','Apple 裝置（無法區分電腦／平板）','Safari'],
  ['unknown','無法判定 · 無法判定','無法判定']
 ];
 for(const [agent,kind,browserName]of deviceCases){visitorAgent=agent;await page.locator('#refreshPortalAdmin').click();await page.waitForFunction(({kind,browserName})=>{const summary=document.querySelector('.visitor-device-summary');return summary?.textContent.includes(kind)&&summary.textContent.includes(browserName);},{kind,browserName});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 visitorAge=3600001;await page.locator('#refreshPortalAdmin').click();await page.locator('#adminVisitors .portal-empty').waitFor();assert.match(await page.locator('#adminVisitors').innerText(),/最近1小時沒有使用紀錄/);visitorAge=0;
 visitorAgent='Mozilla/5.0 (Windows NT 10.0) Chrome/130.0';await page.locator('#refreshPortalAdmin').click();await page.waitForFunction(()=>document.querySelector('.visitor-device-summary')?.textContent.includes('Windows'));

 for(const duration of ['3600','permanent']){await page.locator('[data-ban-kind="ip"]').click();await page.locator('#banDuration').selectOption(duration);await page.locator('#banReason').fill('isolated test');await page.locator('#portalActionForm button[type=submit]').click();await page.locator('#portalActionDialog').waitFor({state:'hidden'});assert.equal(posts.at(-1).body.seconds,duration==='3600'?3600:null);}
 await tab('blocks');page.once('dialog',d=>d.accept());await page.locator('[data-unblock]').click();await page.waitForFunction(()=>!document.querySelector('#refreshPortalAdmin').disabled);assert.equal(posts.at(-1).name,'unblock');
 await tab('history');await page.locator('#portalTheme').click();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 if(process.env.PORTAL_SCREENSHOT_DIR&&prefix==='/'){
  fs.mkdirSync(process.env.PORTAL_SCREENSHOT_DIR,{recursive:true});if(width===1440)await page.locator('#portalTheme').click();await page.screenshot({path:path.join(process.env.PORTAL_SCREENSHOT_DIR,'題庫投稿_管理員預覽_'+width+'.png'),fullPage:true});
 }
 await page.locator('#portalLogout').click();await page.locator('#portalLogin').waitFor();assert.equal(await page.locator('#adminVisitors').innerText(),'');assert.deepEqual(errors,[]);await context.close();console.log('PASS portal browser '+prefix+' '+width+'px: separate pages/tabs, three roles, compact member detail, deactivate, admin/own 8-character passwords, approval role/password, IP bans and clearing');
 }
 }finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
