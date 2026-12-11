import {accountAPI,login,logout,currentMember,changePassword} from './collaboration-api.js';
import {escapeHtml as esc} from './utils.js';
const $=id=>document.getElementById(id),adminPage=document.body.dataset.portalPage==='admin';
const roles={admin:'管理員',contributor:'協作者',user:'使用者'},states={pending:'待審核',processing:'處理中',completed:'已完成',rejected:'已拒絕',needs_check:'需人工核對'};
let member=null,proof='',widget=null,adminBusy=false,adminData=null,selectedMember=null,registrationId=null;
export const canContribute=()=>!!member?.active&&['admin','contributor'].includes(member.role);
const passwordValid=p=>/^[A-Za-z0-9]{8,128}$/.test(p);
function message(text,error=false){$('portalMessage').textContent=text;$('portalMessage').classList.toggle('is-error',error);}
function render(){
 $('portalLogin').hidden=!!member;$('portalAccountBar').hidden=!member;$('portalNavigation').hidden=!member;$('adminPageLink').hidden=member?.role!=='admin';
 if($('portalApply'))$('portalApply').hidden=!!member;
 if($('portalWorkspace'))$('portalWorkspace').hidden=!canContribute();
 if($('portalAdmin'))$('portalAdmin').hidden=member?.role!=='admin';
 $('portalIdentity').textContent=member?member.display_name+' · '+roles[member.role]:'';
 $('portalRoleHint').textContent=adminPage?(member?.role==='admin'?'請從上方分類選擇要管理的內容。':'此頁僅供管理員使用。'):canContribute()?'可使用題庫投稿；原始檔只在本機讀取。':'使用者身分已啟用，可從首頁進入考科對戰；投稿需協作者權限。';
}
async function action(fn){try{await fn();}catch(e){message(e.message||'操作未完成，請稍後重試。',true);}}
function time(s){return s?new Date(s).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}):'—';}
function device(agent=''){
 const ua=String(agent||'');let kind='無法判定',os='無法判定',icon='◇',browser='無法判定';
 if(/bot\b|crawler|spider|curl\/|python|wget\//i.test(ua))return {kind,os,icon,browser:'自動程式／爬蟲'};
 if(/iPad/i.test(ua)||/Macintosh/i.test(ua)&&/Mobile\//i.test(ua)){kind='平板';os='iPadOS';icon='▯';}
 else if(/iPhone|iPod/i.test(ua)){kind='手機';os='iOS';icon='▯';}
 else if(/Android/i.test(ua)){kind=/Mobile/i.test(ua)?'手機':/TV|AFT/i.test(ua)?'其他裝置':'平板（推測）';os='Android';icon='▯';}
 else if(/Windows NT/i.test(ua)){kind='電腦';os='Windows';icon='▱';}
 else if(/CrOS/i.test(ua)){kind='電腦';os='ChromeOS';icon='▱';}
 else if(/Macintosh/i.test(ua)){kind='Apple 裝置（無法區分電腦／平板）';os='macOS／iPadOS';}
 else if(/Linux.*X11|X11.*Linux/i.test(ua)){kind='電腦';os='Linux';icon='▱';}
 if(/Edg(?:A|iOS)?\//i.test(ua))browser='Microsoft Edge';
 else if(/SamsungBrowser\//i.test(ua))browser='Samsung Internet';
 else if(/OPR\/|OPiOS\//i.test(ua))browser='Opera';
 else if(/Firefox\/|FxiOS\//i.test(ua))browser='Firefox';
 else if(/Chrome\/|CriOS\//i.test(ua))browser='Chrome';
 else if(/Chromium\//i.test(ua))browser='Chromium';
 else if(/Version\/.*Safari\//i.test(ua))browser='Safari';
 return {kind,os,icon,browser};
}
const row=html=>'<article class="portal-row">'+html+'</article>';
function memberDetails(){
 const m=adminData?.members.find(m=>m.user_id===selectedMember);if(!m){$('memberDetail').innerHTML='<p class="muted">請選擇帳號。</p>';return;}
 $('memberDetail').innerHTML='<h3>'+esc(m.display_name)+'</h3><p>'+esc(roles[m.role])+' · '+(m.active?'啟用中':'已停用')+'</p><form data-username="'+esc(m.user_id)+'"><label>登入帳號<input name="username" value="'+esc(m.username||'')+'" pattern="[a-z0-9][a-z0-9_.-]{2,31}" maxlength="32" required></label><button type="submit">儲存帳號</button></form>'+(m.role==='admin'?'<p class="muted">管理員請使用上方「變更密碼」修改自己的密碼。</p>':'<form data-role="'+esc(m.user_id)+'"><label>帳號身分<select name="role"><option value="user"'+(m.role==='user'?' selected':'')+'>使用者</option><option value="contributor"'+(m.role==='contributor'?' selected':'')+'>協作者</option></select></label><button type="submit">儲存身分</button></form><div class="actions"><button type="button" data-member-password="'+esc(m.user_id)+'">設定密碼</button><button type="button" data-status="'+esc(m.user_id)+'" data-active="'+(!m.active)+'">'+(m.active?'停用帳號':'重新啟用')+'</button></div><p class="muted">停用後無法登入或投稿；公開題庫仍可供未登入訪客閱讀。</p>');
 for(const b of $('adminMembers').querySelectorAll('[data-member]'))b.setAttribute('aria-pressed',String(b.dataset.member===selectedMember));
}
async function loadAdmin(){
 if(!adminPage||member?.role!=='admin'||adminBusy)return;adminBusy=true;$('refreshPortalAdmin').disabled=true;
 try{
 const d=await accountAPI('admin');adminData=d;
 $('adminRequests').innerHTML=d.requests.length?d.requests.map(r=>row('<div class="portal-top"><h3>'+esc(r.username)+' · '+esc(r.display_name)+'</h3><span class="portal-badge">'+esc(states[r.status]||r.status)+'</span></div><p class="muted">'+esc(time(r.created_at))+'</p><p>'+esc(r.reason||'未填申請說明')+'</p>'+(r.kind!=='create'?'<p class="muted">舊版申請，請拒絕後由帳號身分頁管理。</p>':'')+(r.status==='pending'?'<form data-review="'+esc(r.id)+'">'+(r.kind==='create'?'<div class="field-grid"><label>核准身分<select name="role"><option value="user">使用者</option><option value="contributor">協作者</option></select></label><label>初始密碼<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" pattern="[A-Za-z0-9]{8,128}" placeholder="至少8字元的英文或數字"></label></div>':'<input type="hidden" name="role" value="user">')+'<label>審核備註（選填）<input name="note" maxlength="500"></label><div class="actions">'+(r.kind==='create'?'<button class="primary-btn" name="decision" value="approve" type="submit">核准帳號</button>':'')+'<button name="decision" value="reject" type="submit" formnovalidate>拒絕申請</button></div></form>':''))).join(''):'<p class="portal-empty">目前沒有帳號申請。</p>';
 $('adminMembers').innerHTML=d.members.map(m=>'<button type="button" class="portal-member" data-member="'+esc(m.user_id)+'" aria-pressed="false"><strong>'+esc(m.display_name)+'</strong><span>'+esc(m.username||'尚未設定帳號')+'</span><span class="muted">'+esc(roles[m.role])+' · '+(m.active?'啟用中':'已停用')+'</span></button>').join('')||'<p class="portal-empty">目前沒有帳號。</p>';
 if(!d.members.some(m=>m.user_id===selectedMember))selectedMember=d.members[0]?.user_id;memberDetails();
 $('adminVisitors').innerHTML=d.visitors.filter(v=>Number.isFinite(Date.parse(v.last_seen))&&Date.parse(v.last_seen)>=Date.now()-3600000).map(v=>{
 const info=device(v.user_agent),identity=d.members.find(m=>m.user_id===v.user_id);
 const recent=v.last_page_seen&&Date.now()-Date.parse(v.last_page_seen)<300000,high=Number(v.peak_minute_count)>=d.requestThreshold;
 return row('<div class="portal-top"><h3>'+esc(identity?.username||identity?.display_name||'未登入訪客')+'</h3><span class="portal-badge">'+(recent?'近期使用中':'近期無頁面活動')+'</span></div><dl class="visitor-device-summary"><div><dt>裝置</dt><dd><span aria-hidden="true">'+info.icon+'</span> '+esc(info.kind)+' · '+esc(info.os)+'</dd></div><div><dt>瀏覽器</dt><dd>'+esc(info.browser)+'</dd></div></dl><p class="muted visitor-ip">IP：'+esc(v.ip)+'</p><p>已彙整 '+esc(v.request_count)+' 次 · 最高觀測分鐘值 '+esc(v.peak_minute_count)+(high?' <strong class="frequency-warning">⚠ 請求頻繁，請檢查</strong>':'')+'</p><p class="muted">最近連線 '+esc(time(v.last_seen))+' · 最近頁面 '+esc(time(v.last_page_seen))+' · '+esc(v.last_path)+'</p><details><summary>詳細資料</summary><p class="muted">裝置與瀏覽器依對方提供的資訊概略辨識，可能被隱藏或偽裝，無法確認實際機型。Apple桌面模式可能無法區分電腦與平板。</p><p class="portal-agent">'+esc(v.user_agent)+'</p><p class="muted">首次觀測 '+esc(time(v.first_seen))+'</p></details><button type="button" data-ban-kind="ip" data-target="'+esc(v.ip)+'">封鎖此IP</button>');
 }).join('')||'<p class="portal-empty">最近1小時沒有使用紀錄。</p>';
 $('visitorCapacityHint').textContent='只保留最後活動在1小時內的紀錄；記錄新活動或更新後臺時清除逾時資料。最多5000個IP＋瀏覽器群組。';
 $('adminBlocks').innerHTML=d.blocks.filter(b=>b.kind==='ip').map(b=>{const active=!b.revoked_at&&(!b.expires_at||Date.parse(b.expires_at)>Date.now());return row('<h3>'+esc(b.ip)+' · '+(active?'封鎖中':b.revoked_at?'已解封':'已到期')+'</h3><p>'+esc(b.reason)+'</p><p class="muted">'+(b.expires_at?'期限 '+esc(time(b.expires_at)):'永久')+' · 建立 '+esc(time(b.created_at))+'</p>'+(active?'<button type="button" data-unblock="'+esc(b.id)+'">解除封鎖</button>':''));}).join('')||'<p class="portal-empty">目前沒有IP封鎖紀錄。</p>';
 const names={request_review:'審核帳號申請',request_completed:'完成帳號申請',username_assigned:'設定登入帳號',block_created:'新增IP封鎖',block_revoked:'解除封鎖',account_activated:'重新啟用帳號',account_deactivated:'停用帳號',member_role_changed:'變更帳號身分',member_password_changed:'管理員設定密碼',own_password_changed:'變更自己的密碼',own_name_changed:'變更顯示名稱',self_registered:'自行註冊使用者帳號',exam_match_voided:'作廢考科對戰',bank_access_protected:'啟用動態題庫存取保護'};
 $('adminSecurityAudit').innerHTML=d.history.map(h=>row('<p>'+esc(names[h.action]||h.action)+' · '+esc(time(h.created_at))+'</p>')).join('')||'<p class="portal-empty">目前沒有操作紀錄。</p>';
 }finally{adminBusy=false;$('refreshPortalAdmin').disabled=false;}
}
$('portalLoginForm').addEventListener('submit',e=>{e.preventDefault();const form=e.currentTarget;action(async()=>{const button=form.querySelector('button');button.disabled=true;try{member=await login($('portalAccount').value.trim(),$('portalPassword').value);$('portalPassword').value='';render();window.dispatchEvent(new Event('portal-auth-change'));message(adminPage&&member.role!=='admin'?'此頁僅供管理員使用，請前往題庫投稿。':'已登入。');await loadAdmin();}finally{button.disabled=false;}});});
$('portalLogout').addEventListener('click',()=>action(async()=>{try{await logout();}finally{member=null;adminData=null;selectedMember=null;dialog.close();for(const id of ['adminRequests','adminMembers','memberDetail','adminVisitors','adminBlocks','adminSecurityAudit'])$(id)?.replaceChildren();render();window.dispatchEvent(new Event('portal-auth-change'));message('已登出。');}}));
let theme;try{theme=localStorage.getItem('qb_portal_theme');}catch{}document.body.dataset.theme=theme||(matchMedia('(prefers-color-scheme:dark)').matches?'night':'day');
$('portalTheme').addEventListener('click',()=>{const next=document.body.dataset.theme==='night'?'day':'night';document.body.dataset.theme=next;try{localStorage.setItem('qb_portal_theme',next);}catch{}});
async function prepare(){
 proof='';$('sendAccountRequest').disabled=true;const config=await accountAPI('config',{authenticated:false});
 if(!window.turnstile)await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';s.onload=resolve;s.onerror=reject;document.head.append(s);});
 if(widget!==null){window.turnstile.reset(widget);return;}
 widget=window.turnstile.render('#accountChallenge',{sitekey:config.siteKey,action:'account-request',theme:'auto','refresh-expired':'manual','refresh-timeout':'manual',retry:'never',callback:v=>{proof=v;$('sendAccountRequest').disabled=false;},'expired-callback':()=>{proof='';$('sendAccountRequest').disabled=true;message('驗證已過期，請按「開始驗證」。');},'error-callback':()=>{proof='';$('sendAccountRequest').disabled=true;message('驗證未完成，請按「開始驗證」。',true);}});
}
$('prepareRequest')?.addEventListener('click',()=>action(prepare));
$('accountRequestForm')?.addEventListener('input',()=>{registrationId=null;proof='';$('sendAccountRequest').disabled=true;if(widget!==null){window.turnstile.remove(widget);widget=null;}});
$('accountRequestForm')?.addEventListener('submit',e=>{e.preventDefault();action(async()=>{if(!proof)return;if(!$('requestReason').value.trim())throw new Error('請填寫申請說明。');if(!passwordValid($('requestPassword').value)||$('requestPassword').value!==$('requestRepeatPassword').value)throw new Error('請核對密碼格式與確認密碼。');registrationId??=crypto.randomUUID();const payload={id:registrationId,kind:'create',username:$('requestUsername').value.trim(),name:$('requestName').value.trim(),reason:$('requestReason').value.trim(),password:$('requestPassword').value,token:proof};$('sendAccountRequest').disabled=true;try{const result=await accountAPI('request',{method:'POST',authenticated:false,body:payload});message(result.message+(result.warning?' '+result.warning:'')+' 申請編號：'+result.id);$('accountRequestForm').reset();registrationId=null;}finally{proof='';if(widget!==null){window.turnstile.remove(widget);widget=null;}}});});
const dialog=document.createElement('dialog');dialog.id='portalActionDialog';dialog.innerHTML='<form id="portalActionForm"><h2 id="portalActionTitle"></h2><div id="banFields"><label>封鎖期限<select id="banDuration"><option value="3600">1小時</option><option value="permanent">永久</option></select></label><label>封鎖原因<input id="banReason" maxlength="300"></label><p class="muted">IP封鎖涵蓋整站，可能影響同網路其他人，已下載內容無法收回。</p></div><div id="passwordFields" hidden><p class="muted">8～128字元，可用大小寫英文與數字，不強制混合。</p><label>新密碼<input id="newPortalPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password"></label><label>確認新密碼<input id="repeatPortalPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password"></label></div><p id="portalDialogMessage" role="status"></p><div class="actions"><button id="portalDialogCancel" type="button">取消</button><button class="primary-btn" type="submit">確認</button></div></form>';document.body.append(dialog);let pendingAction;
function clearPasswords(){for(const id of ['newPortalPassword','repeatPortalPassword'])$(id).value='';for(const input of document.querySelectorAll('[data-review] input[name=password]'))input.value='';}
$('portalDialogCancel').addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>{clearPasswords();pendingAction=null;});window.addEventListener('pagehide',clearPasswords);
function openDialog(a,title){pendingAction=a;$('portalActionTitle').textContent=title;$('banFields').hidden=a.type==='password';$('passwordFields').hidden=a.type!=='password';$('banReason').value='';$('portalDialogMessage').textContent='';dialog.showModal();}
$('portalChangePassword').addEventListener('click',()=>openDialog({type:'password'},'變更自己的密碼'));
$('portalActionForm').addEventListener('submit',e=>{e.preventDefault();const button=e.submitter;action(async()=>{button.disabled=true;try{if(pendingAction?.type==='password'){
 const password=$('newPortalPassword').value;if(!passwordValid(password)||password!==$('repeatPortalPassword').value){$('portalDialogMessage').textContent='請輸入8～128字元的英文或數字，且兩次密碼須相同。';return;}
 const target=pendingAction.userId;
 try{if(target)await accountAPI('member-password',{method:'POST',body:{userId:target,password}});else await changePassword(password);}finally{clearPasswords();}
 message('密碼已變更。');
 }else if(pendingAction?.type==='ban'){
 if(!$('banReason').value.trim()){$('portalDialogMessage').textContent='請填寫封鎖原因。';return;}
 await accountAPI('block',{method:'POST',body:{kind:'ip',target:pendingAction.target,reason:$('banReason').value.trim(),seconds:$('banDuration').value==='permanent'?null:3600}});message('封鎖已建立，最多約30秒生效。');await loadAdmin();
 }dialog.close();}catch(e){$('portalDialogMessage').textContent=e.message;}finally{button.disabled=false;}});});
if(adminPage){
 $('refreshPortalAdmin').addEventListener('click',()=>action(loadAdmin));
 const tabs=[...document.querySelectorAll('[data-tab]')];
 function selectTab(button,focus=false){for(const tab of tabs){const selected=tab===button;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;$('panel-'+tab.dataset.tab).hidden=!selected;}if(focus)button.focus();}
 for(const [i,tab]of tabs.entries()){tab.addEventListener('click',()=>selectTab(tab));tab.addEventListener('keydown',e=>{const next=e.key==='ArrowRight'?tabs[(i+1)%tabs.length]:e.key==='ArrowLeft'?tabs[(i+tabs.length-1)%tabs.length]:e.key==='Home'?tabs[0]:e.key==='End'?tabs.at(-1):null;if(next){e.preventDefault();selectTab(next,true);}});}
 $('portalAdmin').addEventListener('submit',e=>{e.preventDefault();const form=e.target,button=e.submitter;action(async()=>{button.disabled=true;try{
 let result;
 if(form.dataset.username){const username=form.elements.username.value.trim();if(!confirm('設定登入帳號為「'+username+'」？'))return;result=await accountAPI('member',{method:'POST',body:{userId:form.dataset.username,username}});}
 else if(form.dataset.role){if(!confirm('變更此帳號身分？'))return;result=await accountAPI('member-role',{method:'POST',body:{userId:form.dataset.role,role:form.elements.role.value}});}
 else if(form.dataset.review){const approve=button.value==='approve',password=form.elements.password?.value;
 if(approve&&!passwordValid(password||'')){message('請設定8～128字元的英文或數字密碼。',true);return;}
 if(!confirm(approve?'核准此帳號並設定初始密碼？請私下交付本人。':'拒絕此申請？'))return;
 try{result=await accountAPI('review',{method:'POST',body:{id:form.dataset.review,approve,note:form.elements.note.value,role:form.elements.role.value,...(approve?{password}:{})}});}finally{if(form.elements.password)form.elements.password.value='';}
 }
 message(result?.warning||'已儲存。',!!result?.warning);await loadAdmin();
 }finally{button.disabled=false;}});});
 $('portalAdmin').addEventListener('click',e=>{
 const pick=e.target.closest('[data-member]');if(pick){selectedMember=pick.dataset.member;memberDetails();}
 const pass=e.target.closest('[data-member-password]');if(pass)openDialog({type:'password',userId:pass.dataset.memberPassword},'設定此帳號密碼');
 const status=e.target.closest('[data-status]');if(status)action(async()=>{const active=status.dataset.active==='true';if(!confirm(active?'重新啟用此帳號？':'停用此帳號？對方將無法登入及投稿。'))return;status.disabled=true;try{const result=await accountAPI(active?'activate':'deactivate',{method:'POST',body:{userId:status.dataset.status}});message(result.warning||'帳號狀態已更新，最多約30秒生效。',!!result.warning);await loadAdmin();}finally{status.disabled=false;}});
 const ban=e.target.closest('[data-ban-kind]');if(ban)openDialog({type:'ban',target:ban.dataset.target},'封鎖 '+ban.dataset.target);
 const unblock=e.target.closest('[data-unblock]');if(unblock)action(async()=>{if(!confirm('解除此IP封鎖？最多約30秒生效。'))return;unblock.disabled=true;try{await accountAPI('unblock',{method:'POST',body:{id:unblock.dataset.unblock}});await loadAdmin();message('已解除封鎖。');}finally{unblock.disabled=false;}});
 });
}
function openRegistration(){if(location.hash==='#portalApply'&&$('portalApply'))$('portalApply').open=true;}
window.addEventListener('hashchange',openRegistration);openRegistration();
export const ready=(async()=>{try{member=await currentMember();render();await loadAdmin();}catch(e){member=null;render();message(e.message,true);}})();
