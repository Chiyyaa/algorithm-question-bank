import {examAPI,accountAPI,login,logout,currentMember,changePassword} from './collaboration-api.js';
import {escapeHtml as esc} from './utils.js';
const $=id=>document.getElementById(id),tiers=['青銅','白銀','黃金','柏金','鑽石'],floor=[0,60,150,270,420],names={algorithm:'演算法 U11',os:'作業系統 U9'},levels={easy:'入門',standard:'標準',challenge:'挑戰'};
let member=null,subject='algorithm',home=null,room=null,answers=[],index=0,busy=false,epoch=0,offset=0,pollTimer,saveTimer,lastSave=0,dirty=false,renderKey='';
let daily=null;
let skillCount=0,skillCastId=null,skillEffectId=null,skillMuted=true,skillOverflow=null;
const mobileLayout=matchMedia('(max-width:650px)');let pocketTab='battle';
const tier=p=>p>=420?4:p>=270?3:p>=150?2:p>=60?1:0;
const now=()=>Date.now()+offset;
function message(text,error=false){$('examMessage').textContent=text;$('examMessage').classList.toggle('is-error',error);}
const storageKey=()=>member?'question_bank_exam_'+member.user_id:null;
function persist(){try{const key=storageKey();if(key)sessionStorage.setItem(key,JSON.stringify({id:room?.id||null,subject,answers,index}));}catch{}}
function stored(){try{return JSON.parse(sessionStorage.getItem(storageKey())||'null');}catch{return null;}}
function authView(){
 $('examLogin').hidden=!!member;$('examAccountBar').hidden=!member;$('examLobby').hidden=!member||!!room;$('examRoom').hidden=!member||!room;
 $('examIdentity').textContent=member?member.display_name:'';
 $('examAdminTools').hidden=member?.role!=='admin'||!!room;syncPocket();
}
function syncPocket(){
 const mobile=mobileLayout.matches,admin=member?.role==='admin',rules=$('examRuleDetails');
 if(pocketTab==='admin'&&!admin)pocketTab='battle';
 $('examPocketTabs').hidden=!mobile;$('examPocketTabAdmin').hidden=!admin;
 if(mobile){$('examPocketBattle').append(rules,$('examSkillLibrary'),$('examBattleOptions'));}
 else{$('examBattleAnchor').after($('examSkillLibrary'),$('examBattleOptions'));$('examPocket').insertBefore(rules,$('examPocketAdmin'));}
 for(const panel of document.querySelectorAll('[data-exam-pocket-panel]')){
  const key=panel.dataset.examPocketPanel,button=document.querySelector('[data-exam-pocket="'+key+'"]');
  panel.hidden=mobile?(key!==pocketTab||key==='admin'&&!admin):key==='battle';
  if(mobile){panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',button.id);}else{panel.removeAttribute('role');panel.removeAttribute('aria-labelledby');}
  const selected=key===pocketTab;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
 }
}
mobileLayout.addEventListener('change',syncPocket);
$('examPocketTabs').addEventListener('click',e=>{const button=e.target.closest('[data-exam-pocket]');if(button){pocketTab=button.dataset.examPocket;syncPocket();}});
$('examPocketTabs').addEventListener('keydown',e=>{
 const tabs=[...$('examPocketTabs').querySelectorAll('[data-exam-pocket]')].filter(b=>!b.hidden),index=tabs.indexOf(e.target);if(index<0)return;
 const next=e.key==='ArrowRight'?tabs[(index+1)%tabs.length]:e.key==='ArrowLeft'?tabs[(index+tabs.length-1)%tabs.length]:e.key==='Home'?tabs[0]:e.key==='End'?tabs.at(-1):null;
 if(next){e.preventDefault();pocketTab=next.dataset.examPocket;syncPocket();next.focus();}
});
async function request(action,body={}){const generation=epoch,data=await examAPI(action,body);if(generation!==epoch)throw new Error('登入狀態已更新，請重試。');return data;}
async function action(fn){if(busy)return;busy=true;const buttons=[...document.querySelectorAll('button,input,select')].map(b=>[b,b.disabled]);buttons.forEach(([b])=>b.disabled=true);try{await fn();}catch(e){message(e.message||'操作未完成，請稍後重試。',true);}finally{busy=false;buttons.forEach(([b,disabled])=>{if(b.isConnected)b.disabled=disabled;});renderDaily();syncSkill();}}
function boardRow(e){return '<tr'+(e.id===member.user_id?' class="exam-self"':'')+'><td>'+esc(e.position)+'</td><td>'+esc(e.name)+(e.computer?'<span class="exam-board-computer">電腦</span>':'')+'</td><td>'+tiers[tier(e.points)]+'</td><td>'+esc(e.points)+'</td></tr>';}
async function loadHome(){
 if(!member)return;const selected=subject,data=await request('home',{subject:selected});if(selected!==subject)return;home=data;
 daily=data.daily;renderDaily();skillCount=data.skills?.lemon??0;$('examLemonCount').textContent=skillCount;const r=data.rating,t=tier(r.points);$('examSeason').textContent=data.season.name;
 $('examRank').innerHTML='<h2 class="exam-rank-name">'+tiers[t]+' <span class="muted">'+r.points+' 分</span></h2>'+(t<4?'<p class="muted">距離'+tiers[t+1]+'還有 '+Math.max(0,floor[t+1]-r.points)+' 分</p>':'<p class="muted">已達鑽石，繼續累積本季積分。</p>')+(r.buff?'<p class="exam-buff">本季升階 Buff：下一場勝利積分加倍，落敗免扣分；和局保留。</p>':'')+(r.protection?'<p class="muted">降階保護剩餘 '+r.protection+' 場勝負局</p>':'');
 $('examStats').innerHTML=['human','cpu'].map(kind=>{const s=r.stats[kind];return '<span>'+(kind==='human'?'真人':'電腦')+'：'+s.wins+' 勝／'+s.losses+' 敗／'+s.draws+' 和</span>';}).join('');
 $('examActive').hidden=!data.activeMatch;$('examActive').innerHTML=data.activeMatch?'你有未完成的對戰。<button type="button" data-exam-resume="'+esc(data.activeMatch)+'">恢復對戰</button>':'';
 $('examLeaderboard').innerHTML='<div class="exam-table-scroll"><table class="exam-table"><thead><tr><th>名次</th><th>名稱</th><th>段位</th><th>積分</th></tr></thead><tbody>'+data.board.map(boardRow).join('')+'</tbody></table></div>';
 $('examOwnRank').textContent=data.own?'你的名次：第 '+data.own.position+' 名 · '+tiers[t]+' · '+r.points+' 分':'';
 $('examHistory').innerHTML=data.history.length?data.history.map(h=>'<div class="exam-history-row"><span>'+esc(names[h.subject])+' · '+(h.kind==='cpu'?'電腦':'真人')+' · '+(h.mode==='ranked'?'排位':h.mode==='friendly'?'友誼':'練習')+' · '+new Date(h.createdAt).toLocaleString('zh-TW')+'</span><button type="button" data-exam-resume="'+esc(h.id)+'">查看</button></div>').join(''):'<p class="muted">還沒有對戰紀錄，從一場電腦對戰開始。</p>';
}
function saveLocally(){dirty=true;persist();scheduleSave();}
function scheduleSave(){
 if(skillBlocked()||saveTimer||!dirty||room?.status!=='playing'||room.players[room.seat].submitted)return;
 saveTimer=setTimeout(async()=>{saveTimer=null;if(busy){scheduleSave();return;}if(room?.status!=='playing')return;lastSave=Date.now();try{const id=room.id,snapshot=JSON.stringify(answers),data=await request('save',{id,responses:answers});if(room?.id!==id)return;if(!data.effect&&JSON.stringify(answers)===snapshot)dirty=false;apply(data);}catch(e){message('作答已留在此分頁，雲端同步未完成：'+e.message,true);}finally{if(dirty)scheduleSave();}},Math.max(1500,lastSave+10000-Date.now()));
}
function schedulePoll(){clearTimeout(pollTimer);if(!room||!['waiting','playing'].includes(room.status))return;pollTimer=setTimeout(async()=>{if(!busy&&room){try{const id=room.id,data=await request('state',{id});if(room?.id===id)apply(data);}catch(e){message('連線中斷時有60秒可返回，計時仍繼續。'+e.message,true);}}schedulePoll();},room.kind==='human'&&room.status==='playing'&&!room.players[room.seat].submitted?7000:15000);}
function apply(data){
 if(room?.id===data.id&&data.revision<room.revision)return;
 const fresh=room?.id!==data.id;offset=data.serverNow-Date.now();room=data;subject=data.subject;$('examSubject').value=subject;
 if(fresh){skillCastId=null;index=0;answers=data.players[data.seat].responses||[];const local=stored();if(local?.id===data.id&&Array.isArray(local.answers)){answers=local.answers;index=Math.min(7,Math.max(0,Number(local.index)||0));dirty=true;}}
 if(data.players[data.seat].submitted){answers=data.players[data.seat].responses||answers;dirty=false;clearTimeout(saveTimer);saveTimer=null;}
 daily=data.daily||daily;renderDaily();skillCount=data.skills?.lemon??skillCount;persist();authView();renderRoom();syncSkill();schedulePoll();if(dirty)scheduleSave();
}
function playerCards(){return '<div class="exam-columns">'+room.players.map((p,i)=>'<div class="exam-player"><strong>'+esc(p?p.name+(i===room.seat?'（你）':''):'等待朋友加入')+'</strong><p class="muted">'+(p?(p.computer?'電腦對手'+(p.level?' · '+levels[p.level]:''):room.status==='waiting'?(p.ready?'已準備':'尚未準備'):p.submitted?'已交卷':'作答中'):'分享代碼邀請朋友')+'</p></div>').join('')+'</div>';}
function responseText(q,response){return !response?.length?'未作答':q.kind==='fill'?response.map((v,i)=>(i+1)+'. '+v).join('\n'):response.map(i=>q.options[i]||'未選擇').join('\n');}
function renderRoom(force=false){
 if(!room)return;const me=room.players[room.seat],key=JSON.stringify([room.id,room.status,index,room.players.map(p=>p&&[p.ready,p.submitted]),me.bountyIndex,daily?.bountyAvailable,me.award]);
 if(!force&&key===renderKey){updateClock();return;}renderKey=key;
 const title='<div class="portal-top"><h2>'+esc(names[room.subject])+' · '+(room.mode==='ranked'?'排位賽':room.mode==='practice'?'練習賽':'友誼賽')+'</h2><strong id="examClock" class="exam-clock"></strong></div>';
 if(room.status==='waiting'){
  $('examRoom').innerHTML='<section class="exam-card">'+title+(room.kind==='human'?'<p class="muted">房間代碼</p><div class="exam-room-code">'+esc(room.code)+'</div><button type="button" data-exam-copy>複製代碼</button>':'<p>電腦已準備，按下準備後開始20分鐘對戰。</p>')+playerCards()+(room.mode==='ranked'?'<p class="muted">'+(Number.isInteger(me.bountyIndex)?'本場已啟用懸賞令，開場後會標黃你的一題。':daily?.bountyAvailable?'可在準備前使用今日懸賞令。':'沒有可使用的懸賞令；可回大廳技能庫領取。')+'</p><button type="button" data-exam-bounty'+(me.ready||Number.isInteger(me.bountyIndex)||!daily?.bountyAvailable?' disabled':'')+'>使用懸賞令</button>':'')+'<div class="actions"><button type="button" class="primary-btn" data-exam-ready'+(me.ready?' disabled':'')+'>'+(me.ready?'等待對手準備':'準備開始')+'</button><button type="button" data-exam-leave>離開房間</button></div></section>';
 }else if(room.status==='playing'){
  let content;
  if(me.submitted)content='<h2>已交卷</h2><p>等待另一位玩家交卷或時間結束後，一起揭曉結果。你已交卷，不會因等待而判定斷線棄權。</p>';
  else{
   const q=room.questions[index],response=answers[index]||[];
   const fields=q.kind==='fill'?Array.from({length:q.blankCount},(_,i)=>'<label>第 '+(i+1)+' 格<input data-exam-fill="'+i+'" maxlength="4000" value="'+esc(response[i]||'')+'" autocomplete="off"></label>').join(''):'<fieldset class="exam-options"><legend>'+(q.kind==='multiple'?'複選題，漏選或多選均算錯。':'單選題')+'</legend>'+q.options.map((o,i)=>'<label><input data-exam-choice type="'+(q.kind==='multiple'?'checkbox':'radio')+'" name="exam-choice" value="'+i+'"'+(response.includes(i)?' checked':'')+'><span>'+esc(o)+'</span></label>').join('')+'</fieldset>';
   content='<nav class="exam-question-nav" aria-label="切換題目">'+room.questions.map((_,i)=>'<button type="button" data-exam-question="'+i+'" aria-current="'+(i===index)+'"'+' class="'+(answers[i]?.some(v=>String(v).trim())?'answered ':'')+(i===me.bountyIndex?'exam-bounty-question':'')+'"'+(i===me.bountyIndex?' title="懸賞題：答對額外+50分"':'')+'>'+(i+1)+'</button>').join('')+'</nav><p class="muted">第 '+(index+1)+'／8 題</p>'+(index===me.bountyIndex?'<p class="exam-bounty-badge">懸賞題 · 答對額外 +50 分</p>':'')+'<pre class="exam-stem">'+esc(q.stem)+'</pre><div id="examAnswerFields">'+fields+'</div><div class="actions"><button type="button" data-exam-prev'+(index===0?' disabled':'')+'>上一題</button><button type="button" data-exam-next'+(index===7?' disabled':'')+'>下一題</button><button type="button" class="primary-btn" data-exam-submit>交卷</button></div><p class="muted">可自由切題，未作答按錯誤計算；交卷後無法修改。</p>';
  }
  $('examRoom').innerHTML='<section class="exam-card">'+title+playerCards()+(room.kind==='human'?'<div class="exam-skill-control"><button type="button" data-exam-skill>🍋 檸檬水來襲 · '+skillCount+' 次</button><p id="examSkillHint" class="muted"></p></div>':'')+'<button type="button" data-exam-leave>投降離開</button></section><section class="exam-card">'+content+'</section>';
 }else if(room.status==='finished'){
  const result=me.award,heading=room.reason==='system_void'?'本局不計分':room.winner===null?'和局':room.winner===room.seat?'你獲勝了':'本局落敗';
  $('examRoom').innerHTML='<section class="exam-card"><h2>'+heading+'</h2><p>'+(room.reason==='system_void'?'本局已判定為無效對戰，不計分。':room.reason==='forfeit'?'有玩家離開或超過60秒未恢復連線。':'本局已完成，答案已公開。')+'</p>'+playerCards()+'<div class="exam-columns">'+room.players.map(p=>'<div><p class="exam-score">'+p.score+'／8 題</p><p class="muted">'+(p.forfeit?'棄權':p.computer?'模擬完成用時：':'完成用時：')+(!p.forfeit?Math.round((p.elapsedMs||0)/1000)+' 秒':'')+'</p></div>').join('')+'</div><p class="exam-score">'+(result?.delta>0?'+':'')+(result?.delta||0)+' 分</p>'+(result?.after!==undefined?'<p>目前 '+tiers[result.tier]+' · '+result.after+' 分</p>':'<p class="muted">本場不影響排位積分。</p>')+(Number.isInteger(me.bountyIndex)?'<p class="exam-bounty-badge">'+(result?.bountyBonus?'懸賞成功 +50 分（已包含於本場積分）':'本場未獲得懸賞加分')+'</p>':'')+(result?.dailyLemon?'<p>每日排位獎勵：🍋 檸檬水來襲 +1 次</p>':'')+(result?.newBuff?'<p class="exam-buff">升上新段位！獲得本季升階 Buff。</p>':result?.buff?'<p class="exam-buff">和局保留升階 Buff。</p>':'')+'<button type="button" data-exam-back>返回對戰大廳</button></section><section class="exam-card"><h2>本場作答與答案</h2>'+room.questions.map((q,i)=>'<details class="exam-result-details"><summary>第 '+(i+1)+' 題'+(q.correct!==undefined?' · '+(q.correct?'答對':'答錯／未作答'):'')+'</summary><pre class="exam-stem">'+esc(q.stem)+'</pre><h3>你的作答</h3><pre class="exam-stem">'+esc(responseText(q,me.responses[i]))+'</pre><h3>正確答案</h3><pre class="exam-stem">'+esc(q.answerText)+'</pre></details>').join('')+'</section>';
 }else $('examRoom').innerHTML='<section class="exam-card"><h2>房間已關閉</h2><p>'+(room.reason==='waiting_timeout'?'等待超過5分鐘，請重新建立房間。':'有玩家離開等待房間。')+'</p><button type="button" data-exam-back>返回對戰大廳</button></section>';
 updateClock();
}

function skillBlocked(){return room?.status==='playing'&&room.effect?.endsAt>now()&&!room.players[room.seat].submitted;}
const skillVideo=$('examSkillVideo'),skillOverlay=$('examSkillOverlay');
function preloadSkill(){if(!skillVideo.getAttribute('src')){skillVideo.src=new URL('../media/lemon-attack.mp4',import.meta.url).href;skillVideo.preload='auto';skillVideo.load();}}
skillOverlay.addEventListener('cancel',e=>e.preventDefault());
$('examSkillSound').addEventListener('click',()=>{skillMuted=!skillMuted;skillVideo.muted=skillMuted;$('examSkillSound').textContent=skillMuted?'開啟聲音':'關閉聲音';skillVideo.play().catch(()=>{});});
skillVideo.addEventListener('error',()=>{if(skillBlocked())$('examSkillStatus').textContent='影片暫時無法載入，效果時間結束後會自動恢復作答。';});
function syncSkill(){
 if(room?.kind==='human'&&['waiting','playing'].includes(room.status))preloadSkill();
 const blocked=skillBlocked();
 if(blocked){
  if(skillEffectId!==room.effect.id){
   skillEffectId=room.effect.id;persist();skillVideo.muted=skillMuted;
   const effectId=skillEffectId,seek=()=>{if(!skillBlocked()||room.effect.id!==effectId)return;skillVideo.currentTime=Math.max(0,Math.min(15.7,(now()-room.effect.startsAt)/1000));skillVideo.play().catch(()=>{$('examSkillStatus').textContent='請點影片開始播放；效果時間結束後會恢復作答。';});};
   if(skillVideo.readyState>=1)seek();else skillVideo.addEventListener('loadedmetadata',seek,{once:true});
  }
  if(!skillOverlay.open){skillOverflow=document.documentElement.style.overflow;document.documentElement.style.overflow='hidden';skillOverlay.showModal();}
  document.querySelector('main').inert=true;
  if(skillVideo.error)$('examSkillStatus').textContent='影片暫時無法載入，效果時間結束後會自動恢復作答。';else $('examSkillStatus').textContent='倒數繼續 · '+Math.max(0,Math.ceil((room.effect.endsAt-now())/1000))+' 秒後恢復作答';
 }else{
  if(skillOverlay.open){skillOverlay.close();skillVideo.pause();document.querySelector('main').inert=false;document.documentElement.style.overflow=skillOverflow||'';skillOverflow=null;}
  skillEffectId=null;if(dirty)scheduleSave();
 }
 const button=document.querySelector('[data-exam-skill]');
 if(button&&room){const reason=room.players.some(p=>p?.submitted)?'雙方仍在作答時才可施放':room.deadline-now()<=60000?'剩餘1分鐘內不能施放':blocked?'影片播放中':room.skillPending?'對手影片進行中':skillCount<1?'技能次數不足':'';button.textContent='🍋 檸檬水來襲 · '+skillCount+' 次';button.disabled=busy||!!reason;$('examSkillHint').textContent=reason||'對手畫面播放約16秒影片，倒數繼續。';}
}
skillVideo.addEventListener('click',()=>{if(skillBlocked())skillVideo.play().catch(()=>{});});

function updateClock(){const e=$('examClock');if(!e||!room)return;const deadline=room.status==='waiting'?room.expiresAt:room.deadline,left=Math.max(0,Math.ceil((deadline-now())/1000));e.textContent=(room.status==='waiting'?'等待剩餘 ':'對戰剩餘 ')+Math.floor(left/60)+':'+String(left%60).padStart(2,'0');}
async function back(){clearTimeout(pollTimer);clearTimeout(saveTimer);saveTimer=null;room=null;answers=[];index=0;dirty=false;renderKey='';syncSkill();persist();authView();await loadHome();}
$('examLoginForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{member=await login($('examAccount').value.trim(),$('examPassword').value);$('examPassword').value='';authView();await loadHome();message('已登入，可以開始對戰。');});});
$('examLogout').addEventListener('click',()=>action(async()=>{if(room&&['waiting','playing'].includes(room.status)){if(!confirm('登出會離開目前對戰；已開始的對戰視為棄權，要繼續嗎？'))return;apply(await request('leave',{id:room.id}));}try{await logout();}finally{try{const key=storageKey();if(key)sessionStorage.removeItem(key);}catch{}epoch++;member=null;room=null;syncSkill();skillCount=0;daily=null;$('examDailyStatus').textContent='';$('examBountyStatus').textContent='';$('examClaimBounty').disabled=false;$('examLemonCount').textContent='—';home=null;answers=[];clearTimeout(pollTimer);clearTimeout(saveTimer);saveTimer=null;$('examRoom').replaceChildren();$('examLeaderboard').replaceChildren();$('examOwnRank').textContent='';$('examProfileDialog').close();authView();message('已登出。');}}));
$('examSubject').addEventListener('change',()=>action(async()=>{subject=$('examSubject').value;await loadHome();}));
function renderDaily(){if(!daily)return;$('examDailyStatus').textContent=daily.day+' · 今日答對5題排位獎勵 '+daily.lemonEarned+'／3 次';$('examBountyStatus').textContent=daily.bountyAvailable?'今日懸賞令可用：1 張':daily.bountyClaimed?'今日懸賞令已領取並使用':'今日懸賞令尚未領取';$('examClaimBounty').disabled=!!daily.bountyClaimed;$('examClaimBounty').textContent=daily.bountyClaimed?'今日已領取':'領取今日懸賞令';}
$('examClaimBounty').addEventListener('click',()=>action(async()=>{daily=await request('daily-claim');renderDaily();message('今日懸賞令已領取，請於當天在排位準備前使用。');}));
$('examRefresh').addEventListener('click',()=>action(loadHome));
$('examVoidForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{if(!confirm('確認為系統故障，作廢此局並重算雙方本季積分與 Buff？'))return;await request('void',{code:$('examVoidCode').value.trim().toUpperCase(),reason:$('examVoidReason').value.trim()});await loadHome();message('對局已作廢，相關積分與 Buff 已重算。');});});
$('examJoinForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{apply(await request('join',{code:$('examCode').value.trim().toUpperCase()}));message('已加入房間。');});});
$('examLobby').addEventListener('click',e=>{const create=e.target.closest('[data-exam-create]'),resume=e.target.closest('[data-exam-resume]');if(create)action(async()=>{const [kind,mode]=create.dataset.examCreate.split(':');try{apply(await request('create',{id:crypto.randomUUID(),subject,kind,mode,level:$('examPracticeLevel').value}));message('房間已建立。');}catch(error){await loadHome();throw error;}});if(resume)action(async()=>{apply(await request('state',{id:resume.dataset.examResume}));message('已讀取對戰。');});});
$('examRoom').addEventListener('input',e=>{if(!room||room.status!=='playing'||skillBlocked())return;const fills=$('examAnswerFields')?.querySelectorAll('[data-exam-fill]');answers[index]=fills?.length?[...fills].map(i=>i.value):[...$('examAnswerFields').querySelectorAll('[data-exam-choice]:checked')].map(i=>Number(i.value));saveLocally();const nav=document.querySelector('[data-exam-question="'+index+'"]');nav?.classList.toggle('answered',answers[index].some(v=>String(v).trim()));});
$('examRoom').addEventListener('click',e=>{const b=e.target.closest('button');if(!b||busy||skillBlocked())return;
 if(b.dataset.examQuestion!==undefined||b.hasAttribute('data-exam-prev')||b.hasAttribute('data-exam-next')){index=b.dataset.examQuestion!==undefined?Number(b.dataset.examQuestion):index+(b.hasAttribute('data-exam-prev')?-1:1);persist();renderRoom(true);}
 else if(b.hasAttribute('data-exam-copy'))action(async()=>{try{await navigator.clipboard.writeText(room.code);message('代碼已複製。');}catch{message('請手動複製房間代碼：'+room.code);}});
 else if(b.hasAttribute('data-exam-bounty'))action(async()=>{apply(await request('bounty',{id:room.id}));message('懸賞令已使用，開場後會標記你的一題。');});
 else if(b.hasAttribute('data-exam-skill'))action(async()=>{skillCastId??=crypto.randomUUID();apply(await request('skill',{id:room.id,type:'lemon',castId:skillCastId}));skillCastId=null;message('🍋 已向對手施放檸檬水來襲！');});
 else if(b.hasAttribute('data-exam-ready'))action(async()=>{apply(await request('ready',{id:room.id}));message('已準備。');});
 else if(b.hasAttribute('data-exam-submit'))action(async()=>{if(!confirm('確定交卷？未作答算錯，交卷後不能修改。'))return;clearTimeout(saveTimer);saveTimer=null;apply(await request('submit',{id:room.id,responses:answers}));message('已交卷。');});
 else if(b.hasAttribute('data-exam-leave'))action(async()=>{if(!confirm(room.status==='waiting'?'離開這個房間？':'投降離開會判負，確定繼續？'))return;apply(await request('leave',{id:room.id}));message('已離開。');});
 else if(b.hasAttribute('data-exam-back'))action(back);
});
$('examProfileButton').addEventListener('click',()=>{$('examDisplayName').value=member.display_name;$('examProfileMessage').textContent='';$('examProfileDialog').showModal();});
$('examCloseProfile').addEventListener('click',()=>$('examProfileDialog').close());
$('examProfileDialog').addEventListener('close',()=>{$('examNewPassword').value='';$('examRepeatPassword').value='';});
$('examProfileForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{try{const result=await accountAPI('profile',{method:'POST',body:{name:$('examDisplayName').value.trim()}});member=result.member;authView();if(!room)await loadHome();$('examProfileMessage').textContent='名稱已更新。';}catch(e){$('examProfileMessage').textContent=e.message;}});});
$('examPasswordForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{const p=$('examNewPassword').value;if(p!==$('examRepeatPassword').value){$('examProfileMessage').textContent='兩次密碼須相同。';return;}try{await changePassword(p);$('examProfileMessage').textContent='密碼已更新。';}catch(e){$('examProfileMessage').textContent=e.message;}finally{$('examNewPassword').value='';$('examRepeatPassword').value='';}});});
let theme;try{theme=localStorage.getItem('qb_portal_theme');}catch{}document.body.dataset.theme=theme||(matchMedia('(prefers-color-scheme:dark)').matches?'night':'day');
$('examTheme').addEventListener('click',()=>{document.body.dataset.theme=document.body.dataset.theme==='night'?'day':'night';try{localStorage.setItem('qb_portal_theme',document.body.dataset.theme);}catch{}});
$('examRules').innerHTML='<div class="exam-table-scroll"><table class="exam-table"><thead><tr><th>段位</th><th>積分</th><th>勝</th><th>負</th><th>和</th></tr></thead><tbody>'+tiers.map((t,i)=>'<tr><td>'+t+'</td><td>'+['0～59','60～149','150～269','270～419','420以上'][i]+'</td><td>+'+[45,35,25,20,20][i]+'</td><td>'+[0,0,0,-10,-15][i]+'</td><td>+'+[20,10,10,10,10][i]+'</td></tr>').join('')+'</tbody></table></div><p>每季首次升至新段位贈送 Buff：下一場勝利積分加倍，落敗免扣分；和局保留。每段位每季僅領一次。升階另有2場勝負局降階保護，積分最低停在新段位門檻。</p><p>排位電腦程度：黃金含以下入門50%／標準50%；柏金入門20%／標準50%／挑戰30%；鑽石入門1%／標準24%／挑戰75%。真人同對手及電腦排位均不限計分場次。</p>';
window.addEventListener('pagehide',()=>{persist();$('examNewPassword').value='';$('examRepeatPassword').value='';});
setInterval(()=>{updateClock();syncSkill();},250);
(async()=>{try{member=await currentMember();authView();if(member){const local=stored();if(local&&names[local.subject]){subject=local.subject;$('examSubject').value=subject;}await loadHome();if(local?.id){try{apply(await request('state',{id:local.id}));}catch{message('原對戰無法恢復，可從大廳查看紀錄。',true);}}}}catch(e){message(e.message,true);authView();}})();
