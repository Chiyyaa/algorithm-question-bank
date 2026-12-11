import {skillMedia} from './skill-media.js';
import {handleExam} from './exam-battle.js';
import {publicBank} from './public-bank.js';
import {handleAccounts,requireMember,json as accountJSON} from './account-portal.js';
import {createSiteGuard} from './site-guard.js';
import {cleanContribution} from '../js/submission-core.js';
const MAX_BYTES=600000;
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const submissions = {
    async fetch(request,env) {
        const url=new URL(request.url),path=url.pathname;
        if(!path.startsWith('/api/contributions/'))return new Response('Not found',{status:404});
        const enabled=env.ACCOUNT_SYSTEM_ENABLED==='true'&&env.SUBMISSION_ENABLED==='true'&&!!env.SUPABASE_SECRET_KEY&&!!env.TURNSTILE_SECRET_KEY&&!!env.TURNSTILE_SITE_KEY;
        if(path==='/api/contributions/config'&&request.method==='GET')return reply({enabled,siteKey:enabled?env.TURNSTILE_SITE_KEY:null});
        if(path!=='/api/contributions/submit'||request.method!=='POST')return reply({error:'不支援的請求'},405);
        if(!enabled)return reply({error:'投稿服務設定中，請稍後再試。'},503);
        if(request.headers.get('Origin')!==url.origin||!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'不支援的請求'},403);
        let requestId=null,acceptedFormat=false;
        try {
            if(Number(request.headers.get('Content-Length'))>MAX_BYTES)return reply({error:'內容過大，請分批投稿。'},413);
            const reader=request.body?.getReader();if(!reader)return reply({error:'格式不符'},400);
            let size=0;const chunks=[];
            for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();return reply({error:'內容過大，請分批投稿。'},413);}chunks.push(value);}
            const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
            const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
            if(!body||Object.keys(body).some(k=>!['requestId','subject','unit','questions','token'].includes(k))||!/^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(body.requestId)||!['algorithm','os'].includes(body.subject)||!/^u([2-9]|[1-9][0-9]{1,2})$/.test(body.unit)||!Array.isArray(body.questions)||!body.questions.length||body.questions.length>100||typeof body.token!=='string'||body.token.length>2048) return reply({error:'格式不符'},400);
            requestId=body.requestId;const questions=body.questions.map(cleanContribution);acceptedFormat=true;
            {const member=await requireMember(request,env);if(!['admin','contributor'].includes(member.role))return reply({error:'此帳號沒有題庫投稿權限。'},403);if(await siteGuard.blockedAccount(member.user_id,env))return reply({error:'帳號已被封鎖。'},403);}
            const metadata=await env.ASSETS.fetch(new Request(new URL('/deployment.json',url)));
            const catalogRevision=(await metadata.json()).contributionCatalogRevision;
            if(!metadata.ok||!/^([0-9a-f]{64})$/.test(catalogRevision||''))return reply({error:'題庫資料更新中，請稍後再投稿。'},503);
            const fetcher=env.__fetch||fetch;
            const verification=await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:body.token,idempotency_key:requestId}),signal:AbortSignal.timeout(15000)});
            const proof=await verification.json();
            if(!verification.ok||proof.success!==true||proof.hostname!==url.hostname||proof.action!=='question-contribution'){console.log({event:'question_contribution',requestId,result:'verification_failed'});return reply({error:'驗證未完成或已過期，請重新驗證。'},403);}
            const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.SUPABASE_SECRET_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
            const signature=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('contribution-rate:'+new Date().toISOString().slice(0,10)+':'+(request.headers.get('CF-Connecting-IP')||'unknown')));
            const clientHash=[...new Uint8Array(signature)].map(v=>v.toString(16).padStart(2,'0')).join('');
            const secret=env.SUPABASE_SECRET_KEY,headers={apikey:secret,'Content-Type':'application/json',...(secret.split('.').length===3?{Authorization:'Bearer '+secret}:{})};
            const response=await fetcher(env.SUPABASE_URL+'/rest/v1/rpc/submit_public_contribution',{method:'POST',headers,body:JSON.stringify({p_request_id:requestId,p_subject:body.subject,p_unit:body.unit,p_questions:questions,p_client_hash:clientHash,p_catalog_revision:catalogRevision}),signal:AbortSignal.timeout(20000)});
            const data=await response.json();
            if(!response.ok){const rate=/CONTRIBUTION_LIMIT/.test(data?.message||''),outdated=/CATALOG_OUTDATED/.test(data?.message||''),invalid=/INVALID_CONTENT|INVALID_UNIT|INVALID_RETRY/.test(data?.message||'');console.log({event:'question_contribution',requestId,subject:body.subject,unit:body.unit,result:rate?'limited':outdated?'catalog_outdated':invalid?'invalid_format':'failed',rpcStatus:response.status,rpcCode:/^[A-Z0-9_]{1,24}$/.test(data?.code||'')?data.code:'unknown'});return reply({error:rate?'投稿過於頻繁或已達今日上限，請稍後再試。':outdated?'題庫資料更新中，請稍後再投稿。':invalid?'格式不符':'投稿未完成，請保留檔案後稍後重試。'},rate?429:invalid?400:503);}
            console.log({event:'question_contribution',requestId,subject:body.subject,unit:body.unit,result:'complete',received:questions.length,added:data.added,duplicates:data.duplicates,review:data.review,questionIds:data.question_ids,historyPruned:data.history_pruned});
            return reply(data);
        } catch(error) {
            if(error?.status===401||error?.status===403)return reply({error:error.message},error.status);
            if(error?.message==='格式不符'||!acceptedFormat&&(error instanceof SyntaxError||error instanceof TypeError))return reply({error:'格式不符'},400);
            console.log({event:'question_contribution',requestId,result:'failed',code:'unavailable'});return reply({error:'投稿未完成，請稍後重試。'},503);
        }
    }
};

const siteGuard=createSiteGuard();
export default {async fetch(request,env,ctx){
 const denied=await siteGuard.check(request,env,ctx);if(denied)return denied;
 const path=new URL(request.url).pathname;
 if(path.startsWith('/api/exam/'))return handleExam(request,env);
 if(path.startsWith('/api/public-bank/'))return publicBank(request,env);
 if(path.startsWith('/api/accounts/'))return handleAccounts(request,env);
 if(path.startsWith('/api/contributions/'))return submissions.fetch(request,env);
 if(env.SITE_GUARD_ENABLED==='true')return path==='/media/lemon-attack.mp4'?skillMedia(request,env):env.ASSETS.fetch(request);
 return new Response('Not found',{status:404});
}};
