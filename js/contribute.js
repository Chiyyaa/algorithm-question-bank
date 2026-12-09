import {SUBJECTS,mergeCollaborationUnits} from './units.js';
import {parseBatchHTML,decodeBatchFile} from './batch-import.js';
import {parseAnswerHTML,pairHTML} from './collaboration-import.js';
import {loadPublishedQuestions,publishedCounts,sessionHeaders} from './collaboration-api.js';
import {mergeQuestionVersions} from './question-versions.js';
import {curatePublishedQuestions} from './question-curation.js';
import {assessContributions,inferDestination} from './submission-core.js';
import {escapeHtml as esc} from './utils.js';
const auth=await import('./account-portal.js');
await auth.ready;
const $=id=>document.getElementById(id),names={algorithm:'演算法',os:'作業系統'};
let version=0,busy=false,publishing=false,entries=[],bank=[],classified=[],requestId=null,challenge=null,token='',config=null;
const builtInCache=new Map();
const publishStatus=document.createElement('p');publishStatus.id='publicationStatus';publishStatus.setAttribute('role','status');publishStatus.setAttribute('aria-live','polite');$('publishContribution').after(publishStatus);
const retryChallenge=document.createElement('button');retryChallenge.type='button';retryChallenge.textContent='重新驗證';retryChallenge.hidden=true;publishStatus.after(retryChallenge);
const publicationStatus=(text,error=false)=>{publishStatus.textContent=text;publishStatus.classList.toggle('is-error',error);};
retryChallenge.addEventListener('click',()=>{if(busy||challenge===null||!window.turnstile)return;token='';publicationStatus('正在重新驗證……');window.turnstile.reset(challenge);sync();});
const status=(text,error=false)=>{$('contributionStatus').textContent=text;$('contributionStatus').classList.toggle('is-error',error);};
function sync(){ $('publishContribution').textContent=publishing?'正在送出……':'送出並公開新題';retryChallenge.hidden=busy||!config?.enabled||!!token||challenge===null||$('submissionActions').hidden; for(const id of ['questionFile','answerFile','clearFiles','contributionSubject','contributionUnit'])$(id).disabled=publishing; $('analyzeFiles').disabled=!auth.canContribute()||busy||!$('questionFile').files.length||!$('answerFile').files.length;$('publishContribution').disabled=!auth.canContribute()||busy||!config?.enabled||!token||!$('confirmPublication').checked||!classified.some(e=>e.kind==='new');$('compareDestination').disabled=!auth.canContribute()||busy; }
function clearAnalysis(){publicationStatus('');version++;entries=[];classified=[];requestId=null;token='';$('confirmPublication').checked=false;for(const id of ['destinationPanel','submissionPreview','submissionReceipt'])$(id).hidden=true;$('submissionList').replaceChildren();$('unresolvedList').replaceChildren();$('submissionActions').hidden=true;if(challenge!==null&&window.turnstile){window.turnstile.remove(challenge);challenge=null;}}
for(const id of ['questionFile','answerFile'])$(id).addEventListener('change',()=>{clearAnalysis();busy=false;status('請確認兩份檔案為同一批題目，再開始辨識。');sync();});
$('clearFiles').addEventListener('click',()=>{clearAnalysis();busy=false;$('questionFile').value='';$('answerFile').value='';status('請選擇題目頁與對應答案頁。');sync();});
async function readFile(file){if(!file||!/^.+\.html?$/i.test(file.name)||file.size>2*1024*1024)throw Error('格式不符：請選擇 2 MB 以內的範本 HTML。');return decodeBatchFile(await file.arrayBuffer());}
async function readBank(){
 const counts=await publishedCounts();mergeCollaborationUnits(counts);
 const tasks=SUBJECTS.flatMap(s=>s.units.filter(u=>u.dataUrl||u.sharedOnly).map(u=>({subject:s.id,unit:u}))),all=[];let cursor=0;
 await Promise.all(Array.from({length:3},async()=>{while(cursor<tasks.length){const {subject,unit}=tasks[cursor++];let local=[];if(unit.dataUrl){if(!builtInCache.has(unit.dataUrl))builtInCache.set(unit.dataUrl,fetch(new URL(unit.dataUrl,import.meta.url),{cache:'no-cache'}).then(async r=>{if(!r.ok)throw Error('題庫載入不完整，請稍後重試。');return r.json();}).catch(error=>{builtInCache.delete(unit.dataUrl);throw error;}));local=await builtInCache.get(unit.dataUrl);}const shared=await curatePublishedQuestions(await loadPublishedQuestions(subject,unit.id),subject,unit.id);all.push(...mergeQuestionVersions(local,shared).map(q=>({...q,subject,unit:unit.id})));}}));return all;
}
async function loadBank(){try{return await readBank();}catch{throw Error('題庫暫時無法完整載入，請稍後重試。');}}
function populateUnits(){const s=SUBJECTS.find(s=>s.id===$('contributionSubject').value);$('contributionUnit').innerHTML='<option value="">請選擇</option>'+(s?.units.filter(u=>u.dataUrl||u.sharedOnly).map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name+(u.topic?' · '+u.topic:''))+'</option>').join('')||'');}
$('contributionSubject').addEventListener('change',()=>{populateUnits();invalidateDestination();});$('contributionUnit').addEventListener('change',invalidateDestination);
function invalidateDestination(){$('inferenceSummary').textContent='已手動調整投稿位置，請重新核對題庫。';version++;classified=[];requestId=null;token='';$('confirmPublication').checked=false;$('submissionPreview').hidden=true;$('submissionReceipt').hidden=true;if(challenge!==null&&window.turnstile){window.turnstile.remove(challenge);challenge=null;}status('投稿位置已變更，請重新核對。');sync();}
function card(e,reason=false){return '<li class="contribution-card"><h3>第 '+esc(e.number)+' 題'+(reason?' · 無法直接投稿':'')+'</h3><div class="question-text">'+esc(e.content?.question||'')+'</div>'+(e.content?.options?.length?'<ul class="option-list">'+e.content.options.map(o=>'<li>'+esc(o)+'</li>').join('')+'</ul>':'')+'<div class="answer-text"><strong>正確答案</strong><br>'+esc(e.content?.correct_answer||'')+'</div>'+(reason?'<p class="is-error">'+esc(e.reason||e.error)+'</p>':'')+'</li>';}
async function configureChallenge(){
 const active=version;
 try{const r=await fetch('./api/contributions/config',{cache:'no-store'});if(!r.ok)throw Error();config=await r.json();if(active!==version||$('submissionActions').hidden)return;if(!config.enabled){$('submissionAvailability').textContent='投稿服務設定中，目前可先辨識與預覽。';sync();return;}
 if(!window.turnstile)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.onload=resolve;script.onerror=reject;document.head.append(script);});
 if(active!==version||$('submissionActions').hidden)return;
 if(challenge!==null)window.turnstile.remove(challenge);
 challenge=window.turnstile.render('#submissionChallenge',{sitekey:config.siteKey,action:'question-contribution',theme:'auto',size:'flexible','refresh-expired':'manual','refresh-timeout':'manual',retry:'never',callback:value=>{if(active!==version)return;token=value;sync();},'expired-callback':()=>{if(active!==version)return;token='';if(!publishing)publicationStatus('驗證已過期，請按「重新驗證」後再送出。');sync();},'error-callback':()=>{if(active!==version)return;token='';publicationStatus('驗證未完成，請按「重新驗證」後再送出。',true);$('submissionAvailability').textContent='驗證尚未完成，請重新整理或稍後再試。';sync();}});
 $('submissionAvailability').textContent='完成驗證後即可送出。';
 }catch{$('submissionAvailability').textContent='投稿服務暫時無法連線，目前可先辨識與預覽。';}sync();
}
function showAssessment(){
 const subject=$('contributionSubject').value,unit=$('contributionUnit').value;
 if(!SUBJECTS.find(s=>s.id===subject)?.units.some(u=>u.id===unit))throw Error('請選擇正確的科目與單元。');
 classified=assessContributions(entries,bank.filter(q=>q.subject===subject));requestId=crypto.randomUUID();
 const fresh=classified.filter(e=>e.kind==='new'),duplicate=classified.filter(e=>e.kind==='duplicate'),review=classified.filter(e=>!['new','duplicate'].includes(e.kind));
 const tooLarge=new TextEncoder().encode(JSON.stringify(fresh.map(e=>e.content))).length>580000;
    $('submissionSummary').textContent='辨識 '+entries.length+' 題 · 已收錄／本批重複 '+duplicate.length+' 題（已排除） · 可新增 '+fresh.length+' 題 · 需核對 '+review.length+' 題。';
 $('submissionList').innerHTML=fresh.map(e=>card(e)).join('');$('unresolvedList').innerHTML=review.map(e=>card(e,true)).join('');$('unresolvedContributions').hidden=!review.length;$('submissionPreview').hidden=false;$('submissionActions').hidden=!fresh.length||tooLarge;$('submissionReceipt').hidden=true;$('confirmPublication').checked=false;publicationStatus('');token='';
 status(tooLarge?'本批新題內容過大，請分成較小的檔案投稿。':fresh.length?'請核對新題內容，確認後送出即公開。':'核對完成，沒有可直接新增的題目。');if(fresh.length&&!tooLarge)configureChallenge();sync();
}
$('analyzeFiles').addEventListener('click',async()=>{clearAnalysis();const active=version;busy=true;sync();status('正在辨識檔案……');
 try{const [q,a]=await Promise.all([readFile($('questionFile').files[0]),readFile($('answerFile').files[0])]);let questions,answers;
 try{questions=parseBatchHTML(q.text);answers=parseAnswerHTML(a.text);}catch{throw Error('格式不符：請依範本提供完整題目頁與列有正確答案的結果頁。');}
 const paired=pairHTML(questions,answers);if(paired.fileIssue||paired.some(e=>e.error)||questions.length!==answers.length)throw Error('格式不符：題目與正確答案無法逐題唯一配對，請確認兩份檔案來自同一批。');
 if(active!==version)return;entries=paired;status('格式符合，正在核對題庫與辨識科目／單元……');bank=await loadBank();if(active!==version)return;
 const destination=inferDestination(questions,bank);$('destinationPanel').hidden=false;
 if(destination){$('contributionSubject').value=destination.subject;populateUnits();$('contributionUnit').value=destination.unit;$('inferenceSummary').textContent='依 '+destination.evidence+'／'+destination.total+' 題的題庫對應，辨識為 '+names[destination.subject]+' '+destination.unit.toUpperCase()+'。請確認投稿位置。';showAssessment();}
 else{$('contributionSubject').value='';populateUnits();$('inferenceSummary').textContent='目前沒有足夠證據自動判斷，請選擇科目與單元後重新核對。';status('請確認科目與單元。');}
 }catch(error){if(active===version)status(error.message||'辨識未完成，請稍後重試。',true);}finally{if(active===version){busy=false;sync();}}});
$('compareDestination').addEventListener('click',async()=>{if(!entries.length||busy)return;const active=++version;busy=true;sync();status('正在重新核對最新題庫……');try{bank=await loadBank();if(active===version)showAssessment();}catch(error){if(active===version)status(error.message||'核對未完成。',true);}finally{if(active===version){busy=false;sync();}}});
$('confirmPublication').addEventListener('change',sync);
$('publishContribution').addEventListener('click',async()=>{if($('publishContribution').disabled)return;const active=version,subject=$('contributionSubject').value,unit=$('contributionUnit').value;busy=true;publishing=true;sync();publicationStatus('正在送出新題並再次去重，請稍候……');status('正在送出新題並再次去重……');
 try{const r=await fetch('./api/contributions/submit',{method:'POST',headers:{'Content-Type':'application/json',...sessionHeaders()},body:JSON.stringify({requestId,subject,unit,questions:classified.filter(e=>e.kind==='new').map(e=>e.content),token}),signal:AbortSignal.timeout(30000)});const receipt=await r.json();if(active!==version)return;if(!r.ok)throw Error(receipt.error||'投稿未完成。');
 $('submissionReceipt').hidden=false;$('submissionActions').hidden=true;$('receiptSummary').textContent='新增 '+receipt.added+' 題 · 重複已排除 '+receipt.duplicates+' 題 · 需核對 '+receipt.review+' 題。';$('receiptId').textContent='投稿編號：'+receipt.request_id;
 $('publishedQuestionLinks').innerHTML=receipt.question_ids.map(id=>'<li><a href="./?subject='+subject+'&unit='+unit+'&question='+id+'" target="_blank" rel="noopener noreferrer">查看 '+names[subject]+' '+unit.toUpperCase()+' 第 '+id+' 題 ↗</a></li>').join('');publicationStatus('投稿已完成。');if(challenge!==null&&window.turnstile){window.turnstile.remove(challenge);challenge=null;}status('投稿已完成，新題已公開於友列協助題。');$('submissionReceiptHeading').focus({preventScroll:true});$('submissionReceipt').scrollIntoView({block:'start'});
 }catch(error){if(active===version){const message=error.name==='TimeoutError'?'送出逾時，請保留檔案並重新驗證後重試。':error.message||'投稿未完成，請保留檔案後重試。';status(message,true);publicationStatus(message,true);}}finally{if(active===version){busy=false;publishing=false;token='';sync();}}});
sync();

window.addEventListener('portal-auth-change',()=>{clearAnalysis();bank=[];busy=false;publishing=false;sync();});
