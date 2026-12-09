// Server-only account controls. Tokens, passwords and service keys never enter logs.
export const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
export class PortalError extends Error {constructor(status,message){super(message);this.status=status;}}
export async function backend(env,path,{method='GET',body,token}={}){
 const key=env.SUPABASE_SECRET_KEY;
 const r=await (env.__fetch||fetch)(env.SUPABASE_URL+path,{method,headers:{apikey:key,...(token?{Authorization:'Bearer '+token}:key?.split('.').length===3?{Authorization:'Bearer '+key}:{}),'Content-Type':'application/json',Prefer:'return=representation'},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 const data=await r.json().catch(()=>null);
 if(!r.ok)throw new PortalError(r.status===401||path.startsWith('/auth/v1/token')&&r.status===400?401:r.status===409?409:503,r.status===401||path.startsWith('/auth/v1/token')&&r.status===400?'帳號或密碼不正確。':r.status===409?'資料已存在或正在處理，請重新核對。':'服務暫時無法完成，請稍後再試。');
 return data;
}
export async function requireMember(request,env,admin=false){
 const token=request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
 if(!token)throw new PortalError(401,'請先登入。');
 const user=await backend(env,'/auth/v1/user',{token});
 if(!user?.id)throw new PortalError(401,'登入已過期，請重新登入。');
 const rows=await backend(env,'/rest/v1/collaboration_members?select=user_id,username,display_name,role,active&user_id=eq.'+encodeURIComponent(user.id));
 const m=rows?.[0];if(!m?.active||!['admin','contributor','user'].includes(m.role))throw new PortalError(403,'帳號尚未授權或已停用。');
 const blocks=await backend(env,'/rest/v1/site_blocks?select=expires_at&kind=eq.account&revoked_at=is.null&user_id=eq.'+m.user_id);
 if(blocks.some(b=>!b.expires_at||Date.parse(b.expires_at)>Date.now()))throw new PortalError(403,'帳號已被封鎖。');
 if(admin&&m.role!=='admin')throw new PortalError(403,'只有管理員可以使用。');
 return m;
}
export async function fingerprint(env,value){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.SUPABASE_SECRET_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export async function guardCookie(env,id){const payload=btoa(JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600}));return payload+'.'+await fingerprint(env,'guard:'+payload);}
export async function cookieIdentity(request,env){const value=request.headers.get('Cookie')?.match(/(?:^|;\s*)qb_guard=([^;]+)/)?.[1];if(!value||value.length>500)return null;const [payload,sig]=value.split('.');if(!sig||await fingerprint(env,'guard:'+payload)!==sig)return null;try{const data=JSON.parse(atob(payload));return data.exp>Date.now()/1000&&/^[0-9a-f-]{36}$/i.test(data.sub)?data.sub:null;}catch{return null;}}
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x);
const username=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(x);
async function bodyOf(request){const reader=request.body?.getReader();if(!reader)throw new PortalError(400,'請填寫完整資料。');let n=0,parts=[];for(;;){const r=await reader.read();if(r.done)break;n+=r.value.length;if(n>8192){await reader.cancel();throw new PortalError(413,'申請內容過長。');}parts.push(r.value);}const out=new Uint8Array(n);let i=0;for(const p of parts){out.set(p,i);i+=p.length;}try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(out));}catch{throw new PortalError(400,'資料格式不符。');}}
async function audit(env,actor,action,detail){await backend(env,'/rest/v1/site_security_audit',{method:'POST',body:{actor_id:actor,action,detail}});}
export async function handleAccounts(request,env){
 const url=new URL(request.url),path=url.pathname.replace('/api/accounts',''),ip=request.headers.get('CF-Connecting-IP');
 try{
  if(env.ACCOUNT_SYSTEM_ENABLED!=='true')return json({error:'帳號功能設定中，原公開題庫仍可使用。'},503);
  if(request.method==='GET'&&path==='/config'){await backend(env,'/rest/v1/rpc/site_portal_status',{method:'POST',body:{}});return json({enabled:true,siteKey:env.TURNSTILE_SITE_KEY});}
  if(request.method==='GET'&&path==='/me'){const member=await requireMember(request,env);return json({member},200,{'Set-Cookie':'qb_guard='+await guardCookie(env,member.user_id)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=3600'});}
  if(request.method==='GET'&&path==='/admin'){
   await requireMember(request,env,true);
   const [requests,members,visitors,blocks,history,portalStatus]=await Promise.all([
    backend(env,'/rest/v1/site_account_requests?select=*&order=created_at.desc&limit=100'),
    backend(env,'/rest/v1/collaboration_members?select=user_id,username,display_name,role,active&order=created_at.asc&limit=1000'),
    backend(env,'/rest/v1/site_visitors?select=*&order=last_seen.desc&limit=100'),
    backend(env,'/rest/v1/site_blocks?select=*&order=created_at.desc&limit=100'),
    backend(env,'/rest/v1/site_security_audit?select=*&order=id.desc&limit=50'),backend(env,'/rest/v1/rpc/site_portal_status',{method:'POST',body:{}})]);
   return json({requests,members,visitors,blocks,history,legacyReadsEnabled:portalStatus.legacyReadsEnabled,requestThreshold:120,blockCacheSeconds:30,statistics:'以伺服器批次觀測為準，非精確人數；峰值為觀測到的分鐘批次值。',visitorCapacity:5000});
  }
  if(request.method!=='POST')return json({error:'不支援的請求'},405);
  if(request.headers.get('Origin')!==url.origin||!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'不支援的請求'},403);
  if(!ip)throw new PortalError(503,'無法確認連線來源。');
  if(!env.ACCOUNT_RATE||!(await env.ACCOUNT_RATE.limit({key:ip+':'+path})).success)throw new PortalError(429,'操作過於頻繁，請稍後再試。');
  const b=await bodyOf(request);if(!b||Array.isArray(b)||typeof b!=='object')throw new PortalError(400,'資料格式不符。');
  if(path==='/login'){
   if(typeof b.account!=='string'||b.account.length>254||typeof b.password!=='string'||b.password.length>512)throw new PortalError(400,'請填寫帳號及密碼。');
   const account=b.account.trim().toLowerCase();if(!username(account)&&!/^\S+@\S+\.\S+$/.test(account))throw new PortalError(401,'帳號或密碼不正確。');
   const rows=await backend(env,'/rest/v1/collaboration_members?select=email,active&'+(account.includes('@')?'email':'username')+'=eq.'+encodeURIComponent(account));
   // A non-existing username still passes through Auth, limiting account enumeration.
   const email=rows?.[0]?.email||'no-account-'+crypto.randomUUID()+'@accounts.invalid';
   const session=await backend(env,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password:b.password}});
   const m=await requireMember(new Request(request.url,{headers:{Authorization:'Bearer '+session.access_token}}),env);
   return json({...session,member:m},200,{'Set-Cookie':'qb_guard='+await guardCookie(env,m.user_id)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=3600'});
  }
  if(path==='/logout')return json({ok:true},200,{'Set-Cookie':'qb_guard=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});
  if(path==='/request'){
   if(!uuid(b.id)||!['create','disable','reset'].includes(b.kind)||!username(b.username)||typeof b.name!=='string'||!b.name.trim()||b.name.length>80||typeof b.contact!=='string'||!b.contact.trim()||b.contact.length>200||typeof b.reason!=='string'||b.reason.length>500||!['contributor','user'].includes(b.role)||typeof b.token!=='string'||b.token.length>2048)throw new PortalError(400,'請完整填寫申請資料。');
   let applicant=null;
   if(b.kind==='disable'){applicant=await requireMember(request,env);if(applicant.role==='admin'||applicant.username!==b.username)throw new PortalError(403,'只能申請停用自己的非管理員帳號。');}
   const verify=await (env.__fetch||fetch)('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:b.token}),signal:AbortSignal.timeout(15000)});
   const proof=await verify.json();if(!verify.ok||!proof.success||proof.hostname!==url.hostname||proof.action!=='account-request')throw new PortalError(403,'驗證未完成或已過期，請重新驗證。');
   const capacity=await backend(env,'/rest/v1/rpc/site_portal_status',{method:'POST',body:{}});if(capacity.requestCount>=3000)throw new PortalError(503,'申請紀錄已達容量，請聯絡管理員。');
   await backend(env,'/rest/v1/site_account_requests',{method:'POST',body:{id:b.id,kind:b.kind,username:b.username,display_name:b.name.trim(),contact:b.contact.trim(),reason:b.reason,requested_role:b.role,applicant_id:applicant?.user_id||null}});
   return json({ok:true,id:b.id,message:'申請已送出，待管理員核對本人身分後審核。'});
  }
  const admin=await requireMember(request,env,true);
  if(path==='/protect-bank'){await backend(env,'/rest/v1/rpc/site_lockdown_bank',{method:'POST',body:{p_admin:admin.user_id}});return json({ok:true});}
  if(path==='/member'){
   if(!uuid(b.userId)||!username(b.username))throw new PortalError(400,'帳號格式為3～32字元的小寫英文、數字、點、底線或連字號。');
   // Names are assigned explicitly; existing email/password/role remain untouched.
   await backend(env,'/rest/v1/collaboration_members?user_id=eq.'+b.userId,{method:'PATCH',body:{username:b.username}});
   await audit(env,admin.user_id,'username_assigned',{user_id:b.userId,username:b.username});return json({ok:true});
  }
  if(path==='/activate'){
   if(!uuid(b.userId)||b.userId===admin.user_id)throw new PortalError(400,'帳號不正確。');
   const target=(await backend(env,'/rest/v1/collaboration_members?select=role&user_id=eq.'+b.userId))?.[0];if(!target||target.role==='admin')throw new PortalError(400,'帳號不正確。');
   await backend(env,'/rest/v1/collaboration_members?user_id=eq.'+b.userId,{method:'PATCH',body:{active:true}});
   await audit(env,admin.user_id,'account_activated',{user_id:b.userId});return json({ok:true});
  }
  if(path==='/review'){
   if(!uuid(b.id)||typeof b.approve!=='boolean'||typeof b.note!=='string'||b.note.length>500||!['user','contributor'].includes(b.role))throw new PortalError(400,'請填寫審核資料。');
   const r=await backend(env,'/rest/v1/rpc/site_claim_request',{method:'POST',body:{p_id:b.id,p_admin:admin.user_id,p_approve:b.approve,p_note:b.note}});
   if(!b.approve)return json({ok:true});
   let password,targetId;
   try{
    if(r.kind==='create'){
     const existing=await backend(env,'/rest/v1/collaboration_members?select=user_id&username=eq.'+encodeURIComponent(r.username));if(existing.length)throw new PortalError(409,'帳號已存在，請人工核對。');
     password='aA9!'+Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,'0')).join('');
     const email='qb-'+crypto.randomUUID()+'@accounts.invalid';
     const created=await backend(env,'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true}});targetId=created.id;
     await backend(env,'/rest/v1/collaboration_members',{method:'POST',body:{user_id:targetId,username:r.username,email,display_name:r.display_name,role:b.role,active:true}});
    }else{
     const target=(await backend(env,'/rest/v1/collaboration_members?select=*&username=eq.'+encodeURIComponent(r.username)))?.[0];
     if(!target||target.role==='admin'||target.user_id===admin.user_id||r.kind==='disable'&&target.user_id!==r.applicant_id)throw new PortalError(403,'申請目標不符，請人工核對。');targetId=target.user_id;
     if(r.kind==='disable')await backend(env,'/rest/v1/collaboration_members?user_id=eq.'+targetId,{method:'PATCH',body:{active:false}});
     else{
      password='aA9!'+Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,'0')).join('');
      await backend(env,'/auth/v1/admin/users/'+targetId,{method:'PUT',body:{password}});
     }
    }
   }catch(e){await backend(env,'/rest/v1/site_account_requests?id=eq.'+r.id,{method:'PATCH',body:{status:'needs_check',result_user_id:null}}).catch(()=>{});throw new PortalError(503,'操作結果需人工核對，請勿重複執行；帳號與資料均未自動刪除。');}
   let recorded=true;try{await backend(env,'/rest/v1/site_account_requests?id=eq.'+r.id,{method:'PATCH',body:{status:'completed',result_user_id:targetId}});await audit(env,admin.user_id,'request_completed',{request_id:r.id,user_id:targetId,kind:r.kind});}catch{recorded=false;}
   return json({ok:true,...(password?{temporaryPassword:password,username:r.username}:{}),...(!recorded?{warning:'操作已完成，紀錄未完整寫入，請保存當次密碼並人工核對。'}:{})});
  }
  if(path==='/block'){
   if(!['ip','account'].includes(b.kind)||![3600,null].includes(b.seconds)||typeof b.reason!=='string'||!b.reason.trim()||b.reason.length>300)throw new PortalError(400,'請填寫封鎖原因及期限。');
   if(b.kind==='account'&&(!uuid(b.target)||b.target===admin.user_id))throw new PortalError(400,'無法封鎖自己。');
   // The target IP must already have been observed, never a browser-supplied proxy header.
   if(b.kind==='ip'){
    if(typeof b.target!=='string'||b.target===ip)throw new PortalError(400,'無法封鎖目前自己的IP。');
    const seen=await backend(env,'/rest/v1/site_visitors?select=ip&ip=eq.'+encodeURIComponent(b.target)+'&limit=1');if(!seen.length)throw new PortalError(400,'找不到已觀測的IP。');
   }
   if(b.kind==='account'){const target=(await backend(env,'/rest/v1/collaboration_members?select=role&user_id=eq.'+b.target))?.[0];if(!target||target.role==='admin')throw new PortalError(400,'不能封鎖管理員帳號。');}
   const activeBlocks=await backend(env,'/rest/v1/site_blocks?select=id&revoked_at=is.null&or='+encodeURIComponent('(expires_at.is.null,expires_at.gt.'+new Date().toISOString()+')')+'&limit=801');if(activeBlocks.length>=800)throw new PortalError(409,'有效封鎖已達容量，請先檢視並解封不再需要的規則。');
   const result=await backend(env,'/rest/v1/site_blocks',{method:'POST',body:{kind:b.kind,ip:b.kind==='ip'?b.target:null,user_id:b.kind==='account'?b.target:null,reason:b.reason.trim(),created_by:admin.user_id,expires_at:b.seconds?new Date(Date.now()+b.seconds*1000).toISOString():null}});
   await audit(env,admin.user_id,'block_created',{block_id:result[0].id});return json({ok:true,propagationSeconds:30});
  }
  if(path==='/unblock'){
   if(!uuid(b.id))throw new PortalError(400,'封鎖編號不正確。');
   await backend(env,'/rest/v1/site_blocks?id=eq.'+b.id+'&revoked_at=is.null',{method:'PATCH',body:{revoked_at:new Date().toISOString(),revoked_by:admin.user_id}});
   await audit(env,admin.user_id,'block_revoked',{block_id:b.id});return json({ok:true,propagationSeconds:30});
  }
  return json({error:'找不到此功能。'},404);
 }catch(e){return json({error:e instanceof PortalError?e.message:'服務暫時無法完成，請稍後再試。'},e instanceof PortalError?e.status:503);}
}
