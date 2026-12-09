import {backend,json} from './account-portal.js';
export async function publicBank(request,env){
 if(env.ACCOUNT_SYSTEM_ENABLED!=='true')return json({error:'題庫服務設定中。'},503);
 if(request.method!=='GET')return json({error:'不支援的請求。'},405);
 const url=new URL(request.url),kind=url.pathname.split('/').at(-1),ip=request.headers.get('CF-Connecting-IP');
 if(!ip||!env.PUBLIC_READ_RATE||!(await env.PUBLIC_READ_RATE.limit({key:ip})).success)return json({error:'讀取過於頻繁，請稍後再試。'},429);
 let target,canonical=kind;
 if(kind==='counts')target='/rest/v1/rpc/public_question_feed_counts';
 else if(['questions','replacements'].includes(kind)){
  const subject=url.searchParams.get('subject'),unit=url.searchParams.get('unit'),offset=Number(url.searchParams.get('offset')||0);
  if(!['algorithm','os'].includes(subject)||!/^u([2-9]|[1-9][0-9]{1,2})$/.test(unit)||!Number.isSafeInteger(offset)||offset<0||offset>50000||offset%500)return json({error:'題庫位置不正確。'},400);
  canonical+='?subject='+subject+'&unit='+unit+'&offset='+offset;
  const params=new URLSearchParams({select:kind==='questions'?'id,content,subject_id,unit_id,public_source':'target_id,target_kind,content,base_content,revision',subject_id:'eq.'+subject,unit_id:'eq.'+unit,visible:'eq.true',order:kind==='questions'?'id.asc':'target_id.asc',limit:'500',offset:String(offset)});
  target='/rest/v1/'+(kind==='questions'?'published_question_feed':'question_replacements')+'?'+params;
 }else return json({error:'找不到此功能。'},404);
 const cache=env.__cache||(typeof caches!=='undefined'?caches.default:null),key=new Request(url.origin+'/__bank_cache_v1/'+canonical);
 try{
  const hit=cache&&await cache.match(key);if(hit)return hit;
  const data=await backend(env,target,kind==='counts'?{method:'POST',body:{}}:{});
  const response=Response.json(data,{headers:{'Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff'}});
  if(cache)await cache.put(key,response.clone());
  return response;
 }catch{return json({error:'題庫暫時無法載入，請稍後重試。'},503);}
}
