import {requireMember,json,PortalError} from './account-portal.js';
import {prepareQuestion,gradePracticeQuestion} from '../js/practice-core.js';
export const EXAM_UNITS=Object.freeze({algorithm:'u11',os:'u9'});
const FILES={algorithm:'algorithm-u11.json',os:'os-u9.json'};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const pools=new Map();
export function cpuLevel(points,r=random()){
 const weights=points>=420?[.01,.25]:points>=270?[.20,.70]:[.50,1];
 return r<weights[0]?'easy':r<weights[1]?'standard':'challenge';
}
export function cpuPlan(level,count=8,rng=random){
 const rates={easy:[.40,.55],standard:[.60,.75],challenge:[.80,.90]},[lo,hi]=rates[level];
 const rate=lo+(hi-lo)*rng();let score=0;for(let i=0;i<count;i++)if(rng()<rate)score++;
 const elapsed={easy:[720000,1140000],standard:[480000,900000],challenge:[300000,720000]}[level];
 return {level,score,elapsedMs:Math.round(elapsed[0]+rng()*(elapsed[1]-elapsed[0]))};
}
async function pool(subject,env){
 if(!FILES[subject])throw new PortalError(400,'請選擇演算法或作業系統。');
 const cached=pools.get(subject);if(cached&&cached.until>Date.now())return cached.items;
 const response=await env.ASSETS.fetch(new Request('https://assets.local/data/'+FILES[subject]));
 if(!response.ok)throw new PortalError(503,'對戰題庫暫時無法使用。');
 const data=await response.json(),items=[];
 for(const q of data){
  // Ranked pool is deliberately stricter than ordinary study/practice; no ambiguous or missing-image questions.
  if(q.image||q.image_url||q.answer_note||/爭議|缺圖|附圖|如下圖|下圖|如圖/.test(q.type+' '+q.question))continue;
  const item=prepareQuestion(q,subject,EXAM_UNITS[subject]);if(item)items.push(item);
 }
 if(items.length<8)throw new PortalError(503,'此科目可核對的題目不足，暫不開放。');
 pools.set(subject,{until:Date.now()+600000,items});return items;
}
async function questions(subject,env){
 const items=[...await pool(subject,env)];for(let i=items.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[items[i],items[j]]=[items[j],items[i]];}
 return items.slice(0,8).map(item=>({id:item.id,unit:item.unit,kind:item.kind,stem:item.question.question,options:item.question.options||[],blankCount:item.answers?.length||0,
  ...(item.kind==='fill'?{answers:item.answers}:{expected:item.expected}),answerText:item.kind==='fill'?item.answers.join('\n'):item.expected.map(i=>item.question.options[i]).join('\n')}));
}
function emptyPlayer(){return {userId:null,name:'',ready:false,submitted:false,forfeit:false,responses:[],draftScore:0,lastSeen:0};}
export function grade(questions,responses){
 if(!Array.isArray(responses)||responses.length>8)throw new PortalError(400,'作答格式不符。');
 return questions.reduce((sum,q,i)=>sum+(gradePracticeQuestion(q,responses[i]||[])?1:0),0);
}
export function transition(state,user,action,payload,now){
 const s=structuredClone(state),seat=s.players.findIndex(p=>p?.userId===user);if(seat<0)throw new PortalError(403,'你不在這個房間。');
 if(['finished','cancelled'].includes(s.status))return s;
 if(s.status==='waiting'&&now>=s.expiresAt){s.status='cancelled';s.reason='waiting_timeout';return s;}
 if(s.status==='playing'){
  // Resolve disconnects before accepting a late heartbeat; finished players never forfeit for waiting.
  for(const p of s.players){if(p?.userId&&!p.submitted&&now-p.lastSeen>=60000){p.forfeit=true;p.submitted=true;p.elapsedMs=Math.max(0,now-s.startedAt);}}
  if(now>=s.deadline)for(const p of s.players){if(p&&!p.submitted){p.submitted=true;p.elapsedMs=1200000;}}
  finish(s);
 }
 if(s.status!=='playing'&&s.status!=='waiting')return s;
 const me=s.players[seat];me.lastSeen=now;
 if(action==='leave'){
  if(s.status==='waiting'){s.status='cancelled';s.reason='player_left';return s;}
  if(!me.submitted){me.forfeit=true;me.submitted=true;me.elapsedMs=Math.max(0,now-s.startedAt);}
  finish(s,true);return s;
 }
 if(action==='ready'&&s.status==='waiting'){
  me.ready=true;
  if(s.players.every(p=>p?.ready)){
   s.status='playing';s.startedAt=now;s.deadline=now+1200000;
   for(const p of s.players)if(p)p.lastSeen=now;
  }
 }
 if(['save','submit'].includes(action)){
  if(s.status!=='playing')throw new PortalError(409,'對戰尚未開始。');
  if(!me.submitted){
   grade(s.questions,payload.responses); // Validate shape before storing any player-supplied values.
   if(payload.responses.some(a=>!Array.isArray(a)||a.length>32||a.some(v=>typeof v!=='number'&&typeof v!=='string'||typeof v==='string'&&v.length>4000)))throw new PortalError(400,'作答格式不符。');
   me.responses=payload.responses;me.draftScore=grade(s.questions,payload.responses);
   if(action==='submit'){me.submitted=true;me.elapsedMs=Math.max(0,Math.min(1200000,now-s.startedAt));}
  }
 }
 finish(s);return s;
}
function finish(s,force=false){
 if(s.status!=='playing')return;
 const [a,b]=s.players;if(!a||!b)return;
 if(!force&&!a.forfeit&&!b.forfeit&&!(a.submitted&&b.submitted))return;
 if(a.forfeit&&b.forfeit){s.reason='system_void';s.winner=null;}
 else if(a.forfeit||b.forfeit){s.reason='forfeit';s.winner=a.forfeit?1:0;}
 else{s.reason='completed';s.winner=a.draftScore!==b.draftScore?(a.draftScore>b.draftScore?0:1):Math.abs(a.elapsedMs-b.elapsedMs)<3000?null:a.elapsedMs<b.elapsedMs?0:1;}
 for(const p of s.players)if(p?.userId){const i=p.bountyIndex;p.bountyCorrect=Number.isInteger(i)&&i>=0&&i<8&&gradePracticeQuestion(s.questions[i],p.responses[i]||[]);}
 s.status='finished';
}
export function publicState(record,user){
 const s=record.state,seat=s.players.findIndex(p=>p?.userId===user),ended=s.status==='finished';
 return {id:s.id,code:s.code,subject:s.subject,unit:EXAM_UNITS[s.subject],kind:s.kind,mode:s.mode,status:s.status,season:s.season,
  createdAt:s.createdAt,expiresAt:s.expiresAt,startedAt:s.startedAt,deadline:s.deadline,serverNow:record.serverNow,revision:record.revision,seat,skills:record.skills,daily:record.daily,effect:record.effect,skillPending:record.skillPending,
  ...(ended?{winner:s.winner,reason:s.reason}:s.status==='cancelled'?{reason:s.reason}:{}),
  players:s.players.map((p,i)=>p?{name:!p.userId&&s.status==='waiting'?'電腦對手（準備中）':p.name,computer:!p.userId,ready:p.ready,submitted:p.submitted,forfeit:p.forfeit,
   ...(ended?{score:p.draftScore,elapsedMs:p.elapsedMs,award:p.award}:{}),...(i===seat?{responses:p.responses,...(Number.isInteger(p.bountyIndex)?{bountyIndex:p.bountyIndex}:{})}:{}),
   ...(!p.userId&&s.status!=='waiting'?{level:s.cpu?.level}:{})}:null),
  questions:s.status==='waiting'?[]:s.questions.map((q,i)=>({id:q.id,unit:q.unit,kind:q.kind,stem:q.stem,options:q.options,blankCount:q.blankCount,...(ended?{answerText:q.answerText,correct:gradePracticeQuestion(q,s.players[seat].responses[i]||[])}:{})}))};
}
const messages={EXAM_BOUNTY_WAITING:'懸賞令只限排位開場前、尚未準備時使用。',EXAM_BOUNTY_EMPTY:'今天沒有可使用的懸賞令，請先在大廳領取。',EXAM_SKILL_HUMAN:'技能只限雙方仍在作答的真人對戰。',EXAM_SKILL_LATE:'剩餘1分鐘內不能施放技能。',EXAM_SKILL_EMPTY:'檸檬水來襲的剩餘次數不足。',EXAM_SKILL_ACTIVE:'影片效果進行中，請稍後再操作。',EXAM_BUSY:'你還有未完成的對戰，請先恢復或離開。',EXAM_NOT_FOUND:'找不到房間或你沒有參戰權限。',EXAM_FULL:'房間已滿。',EXAM_CLOSED:'房間已開始或已關閉。',EXAM_MEMBER_REQUIRED:'請先登入啟用中的帳號。'};
async function rpc(env,name,body){
 // RPC codes are interpreted here without logging upstream response bodies or credentials.
 const key=env.SUPABASE_SECRET_KEY,response=await (env.__fetch||fetch)(env.SUPABASE_URL+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,...(key?.split('.').length===3?{Authorization:'Bearer '+key}:{}),'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 const data=await response.json().catch(()=>null);if(!response.ok){const code=Object.keys(messages).find(c=>String(data?.message).includes(c));
  if(String(data?.message).includes('EXAM_CONFLICT'))throw Object.assign(new PortalError(409,'對戰狀態更新中，請重試。'),{conflict:true});
  throw new PortalError(response.status===409?409:code==='EXAM_MEMBER_REQUIRED'?403:code?400:503,messages[code]||'對戰服務暫時無法完成，請稍後重試。');}
 return data;
}
export async function handleExam(request,env){
 try{
  if(env.ACCOUNT_SYSTEM_ENABLED!=='true')throw new PortalError(503,'考科對戰尚未啟用。');
  const url=new URL(request.url),action=url.pathname.replace('/api/exam/','');
  if(request.method!=='POST'||request.headers.get('Origin')!==url.origin||!request.headers.get('Content-Type')?.startsWith('application/json'))throw new PortalError(403,'請從本站操作。');
  const member=await requireMember(request,env),ip=request.headers.get('CF-Connecting-IP');
  if(!ip||!env.ACCOUNT_RATE||!(await env.ACCOUNT_RATE.limit({key:ip+':'+member.user_id+':exam:'+action})).success)throw new PortalError(429,'操作較頻繁，請稍後再試。');
  const reader=request.body?.getReader();if(!reader)throw new PortalError(400,'資料格式不符。');let parts=[],size=0;
  for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>65536){await reader.cancel();throw new PortalError(413,'作答內容過長。');}parts.push(r.value);}
  const bytes=new Uint8Array(size);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length;}
  let b;try{b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new PortalError(400,'資料格式不符。');}
  if(!b||Array.isArray(b)||typeof b!=='object')throw new PortalError(400,'資料格式不符。');
  if(action==='home')return json(await rpc(env,'exam_home',{p_user:member.user_id,p_subject:b.subject}));
  if(action==='daily-claim')return json(await rpc(env,'exam_daily_claim',{p_user:member.user_id}));
  if(action==='bounty'){if(!uuid(b.id))throw new PortalError(400,'房間資料格式不符。');return json(publicState(await rpc(env,'exam_bounty_use',{p_user:member.user_id,p_id:b.id}),member.user_id));}
  if(action==='void'){
   await requireMember(request,env,true);
   if(typeof b.code!=='string'||!/^[A-F0-9]{8}$/.test(b.code)||typeof b.reason!=='string'||!b.reason.trim()||b.reason.length>300)throw new PortalError(400,'請填寫房間代碼與系統故障原因。');
   return json(await rpc(env,'exam_void',{p_admin:member.user_id,p_code:b.code,p_reason:b.reason}));
  }
  if(action==='create'){
   if(!uuid(b.id)||!['cpu','human'].includes(b.kind)||!['ranked','practice','friendly'].includes(b.mode)||!FILES[b.subject]||b.kind==='cpu'&&b.mode==='friendly'||b.kind==='human'&&b.mode==='practice')throw new PortalError(400,'請選擇有效的對戰模式。');
   const home=await rpc(env,'exam_home',{p_user:member.user_id,p_subject:b.subject});
   const qs=await questions(b.subject,env),a=emptyPlayer(),opponent=b.kind==='cpu'?emptyPlayer():null;
   let cpu;if(opponent){const level=b.mode==='practice'&&['easy','standard','challenge'].includes(b.level)?b.level:cpuLevel(home.rating.points);cpu=cpuPlan(level);opponent.name={easy:'玩家A',standard:'玩家B',challenge:'湯凱翔'}[level]+'（電腦）';opponent.ready=true;opponent.submitted=true;opponent.draftScore=cpu.score;opponent.elapsedMs=cpu.elapsedMs;}
   const record=await rpc(env,'exam_create',{p_user:member.user_id,p_id:b.id,p_state:{subject:b.subject,kind:b.kind,mode:b.mode,questions:qs,players:[a,opponent],...(cpu?{cpu}:{})}});
   return json(publicState(record,member.user_id));
  }
  if(action==='join'){
   if(typeof b.code!=='string'||!/^[A-F0-9]{8}$/.test(b.code))throw new PortalError(400,'請輸入8碼房間代碼。');
   return json(publicState(await rpc(env,'exam_join',{p_user:member.user_id,p_code:b.code}),member.user_id));
  }
  if(action==='skill'){if(!uuid(b.id)||!uuid(b.castId)||b.type!=='lemon')throw new PortalError(400,'技能資料格式不符。');return json(publicState(await rpc(env,'exam_skill_cast',{p_user:member.user_id,p_id:b.id,p_cast:b.castId}),member.user_id));}
  if(!['state','ready','save','submit','leave'].includes(action)||!uuid(b.id))throw new PortalError(400,'找不到此對戰操作。');
  for(let attempt=0;attempt<3;attempt++){
   const record=await rpc(env,'exam_read',{p_user:member.user_id,p_id:b.id});
   const blocked=record.effect?.endsAt>record.serverNow&&['save','submit'].includes(action);
   const next=transition(record.state,member.user_id,blocked?'state':action,b,record.serverNow);
   try{return json(publicState(await rpc(env,'exam_commit',{p_user:member.user_id,p_id:b.id,p_revision:record.revision,p_state:next}),member.user_id));}
   catch(e){if(!e.conflict||attempt===2)throw e;}
  }
 }catch(e){return json({error:e instanceof PortalError?e.message:'對戰暫時無法完成，請稍後重試。'},e instanceof PortalError?e.status:503);}
}
