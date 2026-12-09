import {backend,cookieIdentity,fingerprint,json} from './account-portal.js';
// Per-isolate caches reduce database traffic. Not a distributed, exact request counter.
export function createSiteGuard(){
 let snapshot=null,expires=0,pending;
 const visitors=new Map();
 async function rules(env){
  if(snapshot&&expires>Date.now())return snapshot;
  if(!pending)pending=(async()=>{
   const [blocks,inactive]=await Promise.all([
    backend(env,'/rest/v1/site_blocks?select=kind,ip,user_id,expires_at&revoked_at=is.null&or='+encodeURIComponent('(expires_at.is.null,expires_at.gt.'+new Date().toISOString()+')')+'&limit=1000'),
    backend(env,'/rest/v1/collaboration_members?select=user_id&active=eq.false&limit=5000')]);
   if(blocks.length>=1000||inactive.length>=5000)throw Error('Guard capacity');
   snapshot={blocks,inactive};expires=Date.now()+30000;return snapshot;
  })().finally(()=>{pending=null;});
  return pending;
 }
 return {
  async check(request,env,ctx){
   if(env.SITE_GUARD_ENABLED!=='true')return null;
   try{
    const ip=request.headers.get('CF-Connecting-IP');if(!ip)return json({error:'無法確認連線來源。'},503);
    const [{blocks,inactive},user]=await Promise.all([rules(env),cookieIdentity(request,env)]);
    const banned=blocks.some(b=>(!b.expires_at||Date.parse(b.expires_at)>Date.now())&&(b.kind==='ip'?b.ip===ip:user&&b.user_id===user));
    if(banned||user&&inactive.some(m=>m.user_id===user))return new Response('此連線或帳號目前已被停用。請聯絡管理員。',{status:403,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    const path=new URL(request.url).pathname;
    // Do not turn an admin's own polling into apparent public site activity.
    if(!path.startsWith('/api/accounts/admin')){
     const ua=(request.headers.get('User-Agent')||'未提供').slice(0,500),key=ip+'\n'+ua;
     let visit=visitors.get(key);
     if(!visit){if(visitors.size>=5000){const oldest=visitors.keys().next().value;visitors.delete(oldest);}visit={count:0,flushed:0,page:false,path:''};visitors.set(key,visit);}
     visit.count=Math.min(1000000,visit.count+1);
     const page=request.headers.get('Sec-Fetch-Dest')==='document'||request.headers.get('Accept')?.includes('text/html');
     if(page){visit.page=true;visit.path=path.slice(0,200);}
     if(Date.now()-visit.flushed>=30000||visit.count>=120){
      const batch={count:visit.count,page:visit.page,path:visit.path};visit.flushed=Date.now();visit.count=0;visit.page=false;
      const record=(async()=>{try{await backend(env,'/rest/v1/rpc/site_record_visit',{method:'POST',body:{p_key:await fingerprint(env,'visitor:'+key),p_ip:ip,p_agent:ua,p_user:user,p_count:batch.count,p_path:batch.path,p_page:batch.page}});}catch{/* Observability must not block a legitimate visit. */}})();
      if(ctx?.waitUntil)ctx.waitUntil(record);else await record;
     }
    }
    return null;
   }catch{return json({error:'存取檢查暫時無法完成，請稍後再試。'},503);}
  },
  async blockedAccount(userId,env){const {blocks}=await rules(env);return blocks.some(b=>b.kind==='account'&&b.user_id===userId&&(!b.expires_at||Date.parse(b.expires_at)>Date.now()));}
 };
}
