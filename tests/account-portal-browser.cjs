const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist');
(async()=>{let server,browser;try{
 server=http.createServer((req,res)=>{let p=new URL(req.url,'http://local').pathname.replace(/^\/algorithm-question-bank(?=\/|$)/,'');if(p==='/')p='/index.html';if(p==='/js/collaboration-config.js')return res.writeHead(200,{'content-type':'text/javascript'}).end('export const collaborationConfig={enabled:true,url:"https://fixture.supabase.co",publishableKey:"sb_publishable_fixture"};');const f=path.resolve(root,'.'+p);if(!f.startsWith(root+path.sep))return res.writeHead(403).end();fs.readFile(f,(e,b)=>res.writeHead(e?404:200,{'content-type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.json':'application/json'}[path.extname(f)]||'application/octet-stream'}).end(b));});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'msedge',headless:true});
 const ids={admin:'10000000-0000-4000-8000-000000000001',contributor:'10000000-0000-4000-8000-000000000002',user:'10000000-0000-4000-8000-000000000003'};
 for(const prefix of ['/','/algorithm-question-bank/'])for(const width of [1440,390]){
 const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage(),errors=[],posts=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));let active=null,legacyReads=true;
 const members=Object.entries(ids).map(([role,id])=>({user_id:id,username:role,display_name:'測試'+({admin:'管理員',contributor:'協作者',user:'使用者'}[role]),role,active:true}));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.pathname.includes('/api/accounts/')){
   const name=u.pathname.split('/').at(-1),body=route.request().postDataJSON();
   if(name==='login'){active=members.find(m=>m.username===body.account);return route.fulfill({json:{access_token:active.username,refresh_token:'fixture-refresh',member:active,user:{id:active.user_id}}});}
   if(name==='me')return route.fulfill({json:{member:active}});
   if(name==='logout'){active=null;return route.fulfill({json:{ok:true}});}
   if(name==='protect-bank'){legacyReads=false;return route.fulfill({json:{ok:true}});}
   if(name==='admin')return route.fulfill({json:{legacyReadsEnabled:legacyReads,requests:[{id:'20000000-0000-4000-8000-000000000001',kind:'create',username:'new-user',display_name:'申請者',contact:'私下核對',reason:'測試申請',requested_role:'user',status:'pending',created_at:new Date().toISOString()}],members,visitors:[{ip:'192.0.2.99',user_agent:'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0',user_id:ids.user,request_count:520,minute_count:140,peak_minute_count:140,last_seen:new Date().toISOString(),last_page_seen:new Date().toISOString(),first_seen:new Date().toISOString(),minute_bucket:new Date().toISOString(),last_path:'/algorithm-Karina/'}],blocks:[{id:'30000000-0000-4000-8000-000000000001',kind:'ip',ip:'192.0.2.88',reason:'測試封鎖',created_at:new Date().toISOString(),expires_at:null,revoked_at:null}],history:[],requestThreshold:120}});
   if(name==='block'||name==='unblock'){posts.push({name,body});return route.fulfill({json:{ok:true}});}
   return route.fulfill({json:{enabled:true,siteKey:'fixture'}});
  }
  if(u.origin===origin)return route.continue();if(u.hostname==='fixture.supabase.co')return route.fulfill({json:{}});return route.abort();
 });
 await page.goto(origin+prefix+'contribute.html');await page.waitForURL('**/collaborate.html');assert.equal(await page.locator('#portalWorkspace').isHidden(),true);
 async function signIn(role){await page.locator('#portalAccount').fill(role);await page.locator('#portalPassword').fill('fixture-password');await page.locator('#portalLoginForm button').click();await page.locator('#portalAccountBar').waitFor();}
 await signIn('user');assert.equal(await page.locator('#portalWorkspace').isHidden(),true);assert.equal(await page.locator('#portalAdmin').isHidden(),true);assert.match(await page.locator('#portalRoleHint').innerText(),/尚未開放/);await page.locator('#portalLogout').click();await page.locator('#portalLogin').waitFor();
 await signIn('contributor');await page.locator('#portalWorkspace').waitFor();assert.equal(await page.locator('#portalAdmin').isHidden(),true);await page.locator('#portalLogout').click();await page.locator('#portalLogin').waitFor();
 await signIn('admin');await page.locator('#adminVisitors .frequency-warning').waitFor();await page.locator('#protectBank').waitFor();page.once('dialog',d=>d.accept());await page.locator('#protectBank').click();await page.locator('#bankProtectionSetup').waitFor({state:'hidden'});assert.match(await page.locator('#adminVisitors').innerText(),/⚠ 請求頻繁，請檢查/);assert.match(await page.locator('#adminVisitors').innerText(),/Windows · Chrome/);
 await page.locator('[data-ban-kind="ip"]').click();await page.locator('#banDuration').selectOption('3600');await page.locator('#banReason').fill('測試一小時封鎖');await page.locator('#portalActionForm button[type=submit]').click();await page.locator('#portalActionDialog').waitFor({state:'hidden'});assert.equal(posts.at(-1).body.seconds,3600);
 await page.locator('[data-ban-kind="ip"]').click();await page.locator('#banDuration').selectOption('permanent');await page.locator('#banReason').fill('測試永久封鎖');await page.locator('#portalActionForm button[type=submit]').click();await page.locator('#portalActionDialog').waitFor({state:'hidden'});assert.equal(posts.at(-1).body.seconds,null);
 page.once('dialog',d=>d.accept());await page.locator('[data-unblock]').click();await page.waitForFunction(()=>!document.querySelector('#refreshPortalAdmin').disabled);assert.equal(posts.at(-1).name,'unblock');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 if(process.env.PORTAL_SCREENSHOT_DIR&&prefix==='/'){
  fs.mkdirSync(process.env.PORTAL_SCREENSHOT_DIR,{recursive:true});if(width===1440)await page.locator('#portalTheme').click();await page.screenshot({path:path.join(process.env.PORTAL_SCREENSHOT_DIR,'題庫投稿_管理員預覽_'+width+'.png'),fullPage:true});
 }
 await page.locator('#portalLogout').click();await page.locator('#portalLogin').waitFor();assert.equal(await page.locator('#adminVisitors').innerText(),'');assert.deepEqual(errors,[]);await context.close();console.log('PASS portal browser '+prefix+' '+width+'px: legacy redirect, three roles, admin-only IP/device records, abnormal-count label, 1h/permanent ban, unban, logout clearing, responsive layout');
 }
 }finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
