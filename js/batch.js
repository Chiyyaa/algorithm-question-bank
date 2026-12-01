import {parseBatchHTML,decodeBatchFile,MAX_BATCH_BYTES} from './batch-import.js?v=20261030-batch1';
import {createBatchIndex,compareBatchQuestions,batchQuestionHref,checkBatchResponses} from './batch-core.js?v=20261118-os78';
import {escapeHtml as esc} from './utils.js?v=20261017-formats1';

export function initBatch({getUnits,loadUnit,enrichRows=(rows)=>rows}){
    const $=id=>document.getElementById(id);
    let subject=null,questions=[],version=0,busy=false,mode='lookup';
    const lookupSubtitle=$('batchSubtitle').innerHTML;
    const names={algorithm:'演算法',os:'作業系統'};
    function status(text,error=false){$('batchStatus').textContent=text;$('batchStatus').classList.toggle('is-error',error);$('batchStatus').setAttribute('role',error?'alert':'status');}
    function sync(){$('batchCompare').disabled=busy||!questions.length||!subject;$('batchScope').disabled=busy;}
    function clearResults(){$('batchResults').hidden=true;$('batchResultList').replaceChildren();$('batchResultSummary').textContent='';$('batchUnverified').hidden=true;$('batchUnverifiedList').replaceChildren();}
    function imageBadge(q,references=[]){return q.hasImage||references.some(ref=>ref.image)?'<span class="batch-state batch-state-review">含圖片／圖表</span>':'';}
    function details(q){
        return '<details class="batch-original"><summary>查看完整題目與選項</summary><div class="batch-stem">'+esc(q.stem)+'</div>'+
            (q.options.length?'<ul class="batch-options">'+q.options.map(o=>'<li>'+esc(o.label+'．'+o.text)+'</li>').join('')+'</ul>':'<p class="batch-muted">填空 '+q.blankCount+' 格</p>')+'</details>';
    }
    function refreshUnits(){
        const saved=$('batchScope').value||'all',units=subject?getUnits(subject):[];
        $('batchScope').innerHTML='<option value="all">全部單元</option>'+units.map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name)+'</option>').join('');
        $('batchScope').value=units.some(u=>u.id===saved)?saved:'all';
    }
    function reset(){version++;busy=false;questions=[];$('batchFile').value='';$('batchPreview').hidden=true;$('batchPreviewList').replaceChildren();clearResults();status(mode==='recheck'?'請匯入已保存作答的 HTML，再開始二次檢查。':'請匯入題目頁 HTML，先確認辨識內容，再批次查答案。');sync();}
    $('batchFile').addEventListener('change',async()=>{
        const token=++version,file=$('batchFile').files[0];questions=[];busy=false;clearResults();$('batchPreview').hidden=true;$('batchPreviewList').replaceChildren();sync();
        if(!file){status('請選擇題目頁 HTML。');return;}
        try{
            if(!/\.html?$/i.test(file.name))throw new Error('目前僅支援 .html 或 .htm 題目頁。');
            if(file.size>MAX_BATCH_BYTES)throw new Error('檔案超過 2 MB，請改用較小的題目頁。');
            status('正在辨識題目……');
            const decoded=decodeBatchFile(await file.arrayBuffer());if(token!==version)return;
            const parsed=parseBatchHTML(decoded.text);if(token!==version)return;questions=parsed;
            $('batchPreviewSummary').textContent='已辨識 '+questions.length+' 題，依檔案中出現的順序排列。';
            $('batchPreviewList').innerHTML=questions.map(q=>'<li><span class="batch-preview-number">第 '+q.number+' 題</span><span>'+esc(q.stem.slice(0,110)||'題幹不完整')+'</span>'+imageBadge(q)+details(q)+'</li>').join('');
            $('batchPreview').hidden=mode==='recheck';status(decoded.warning||(mode==='recheck'?'已辨識 '+questions.length+' 題；讀取到 '+questions.filter(q=>q.response.state==='saved').length+' 題的已保存作答。請按「開始二次檢查」。':'請確認預覽內容；接著按「批次查答案」。'));sync();
        }catch(error){if(token===version){questions=[];status(error.message||'無法讀取這份檔案。',true);sync();}}
    });
    function setMode(next) {
        if (mode===next) return;
        mode=next;version++;busy=false;clearResults();
        if(!questions.length)$('batchFile').value='';
        const checking=mode==='recheck';
        for(const [id,active] of [['batchLookupTab',!checking],['batchRecheckTab',checking]]) {
            $(id).setAttribute('aria-selected',String(active));$(id).tabIndex=active?0:-1;
        }
        $('batchWorkspace').setAttribute('aria-labelledby',checking?'batchRecheckTab':'batchLookupTab');
        $('batchSubtitle').innerHTML=checking?'匯入作答後的 HTML，核對作答內容，僅列出答錯與無法核對的題目。':lookupSubtitle;
        $('batchFileLabel').textContent=checking?'作答後 HTML':'題目頁 HTML';
        $('batchCompare').textContent=checking?'開始二次檢查':'批次查答案';
        $('batchClear').textContent=checking?'清除檔案':'清除本次匯入';
        $('batchImportHelp').textContent='單檔最多 2 MB、100 題。檔案只在這台裝置讀取，不會上傳或自動修改題庫。'+(checking?'檔案需包含完整題目、選項與已保存的勾選／填空內容。填空依題庫文字核對，不推算代數等價答案。':'目前支援題目頁 HTML。');
        $('batchResultsHeading').textContent=checking?'作答錯誤的題目':'查題結果';
        $('batchPreview').hidden=checking||!questions.length;
        status(questions.length?'已辨識 '+questions.length+' 題，請按「'+$('batchCompare').textContent+'」。':checking?'請匯入已保存作答的 HTML，再開始二次檢查。':'請匯入題目頁 HTML，先確認辨識內容，再批次查答案。');sync();
    }
    for(const [id,next] of [['batchLookupTab','lookup'],['batchRecheckTab','recheck']]) {
        $(id).addEventListener('click',()=>setMode(next));
        $(id).addEventListener('keydown',event=>{
            if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
            event.preventDefault();const target=event.key==='Home'?'lookup':event.key==='End'?'recheck':mode==='lookup'?'recheck':'lookup';
            setMode(target);$(target==='lookup'?'batchLookupTab':'batchRecheckTab').focus();
        });
    }
    function responseHTML(input) {
        const values=input.response?.values||[];
        const lines=input.kind==='fill'?values.map((v,i)=>'第 '+(i+1)+' 格：'+(v||'未保存作答')):
            values.map(i=>input.options[i]).filter(Boolean).map(o=>o.label+'．'+o.text);
        return '<div class="batch-user-answer"><strong>你的作答</strong>'+(lines.length?lines.map(v=>'<p>'+esc(v)+'</p>').join(''):'<p>未讀取到已保存的作答</p>')+'</div>';
    }
    function recheckCard(row) {
        const wrong=row.checkStatus==='incorrect',number=row.input.sourceNumber||row.input.number;
        return '<li class="batch-result" data-batch-number="'+row.input.number+'" data-check-status="'+row.checkStatus+'"><div class="batch-result-heading"><h3>第 '+esc(number)+' 題</h3><span class="batch-state batch-state-review">'+(wrong?'作答錯誤':'無法核對')+'</span>'+imageBadge(row.input,row.references)+'</div><div class="batch-stem">'+esc(row.input.stem)+'</div>'+responseHTML(row.input)+
            (wrong?'<div class="batch-answer"><strong>題庫答案</strong>'+row.answers.map(a=>'<p>'+esc(a)+'</p>').join('')+'</div>':'<p class="batch-reason">'+esc(row.reason)+'</p>')+
            row.notes.map(note=>'<p class="batch-note">'+esc(note)+'</p>').join('')+details(row.input)+
            (row.references.length?'<div class="batch-candidates">'+row.references.map(ref=>'<a class="batch-question-link" href="'+esc(batchQuestionHref(ref))+'" target="_blank" rel="noopener noreferrer">查看題庫：'+names[ref.subject]+' '+esc(ref.unit.toUpperCase())+' 第 '+ref.id+' 題 ↗<span class="sr-only">（開啟新分頁）</span></a>').join('')+'</div>':'')+'</li>';
    }
    function showRecheck(rows,warnings) {
        const checked=checkBatchResponses(rows,{incomplete:warnings.length>0});
        const wrong=checked.filter(row=>row.checkStatus==='incorrect'),unknown=checked.filter(row=>row.checkStatus==='unverified');
        $('batchResultList').innerHTML=wrong.map(recheckCard).join('');
        $('batchResults').hidden=!wrong.length;$('batchResultSummary').textContent=wrong.length?'共 '+wrong.length+' 題，依原始題號排列。':'';$('batchCoverage').textContent='';
        $('batchUnverifiedList').innerHTML=unknown.map(recheckCard).join('');$('batchUnverified').hidden=!unknown.length;
        $('batchUnverifiedCoverage').textContent='以下題目未判定對錯，請依原因核對原始檔案或題庫。'+(warnings.length?'本次載入提醒：'+warnings.join('；'):'');
        status('檢查完成。'+(wrong.length||unknown.length?'作答錯誤 '+wrong.length+' 題，無法核對 '+unknown.length+' 題。':''));
        const target=wrong.length?$('batchResultsHeading'):unknown.length?$('batchUnverifiedHeading'):null;
        if(target){target.focus({preventScroll:true});target.parentElement.scrollIntoView({block:'start',behavior:'instant'});}
    }
    $('batchClear').addEventListener('click',reset);
    $('batchScope').addEventListener('change',()=>{version++;clearResults();status(questions.length?'範圍已變更，請重新'+(mode==='recheck'?'二次檢查。':'批次查答案。'):'請先匯入題目頁 HTML。');sync();});
    $('batchCompare').addEventListener('click',async()=>{
        if(busy||!questions.length||!subject)return;
        const token=++version,activeSubject=subject,scope=$('batchScope').value,units=getUnits(subject).filter(u=>scope==='all'||u.id===scope);
        if(!units.length){status('這個範圍目前沒有可用單元。',true);return;}
        busy=true;sync();clearResults();status('正在載入題庫並比對……');
        try{
            const entries=[],warnings=[];let cursor=0,loaded=0;
            async function worker(){while(cursor<units.length){const unit=units[cursor++];try{
                const result=await loadUnit(activeSubject,unit.id);if(token!==version)return;
                entries.push(...result.questions.map(q=>({...q,subject:activeSubject,unit:unit.id})));loaded++;
                if(result.warning)warnings.push(unit.name+'：'+result.warning);
            }catch{if(token!==version)return;warnings.push(unit.name+' 暫時無法載入');}}}
            await Promise.all(Array.from({length:Math.min(3,units.length)},worker));if(token!==version)return;
            if(!loaded)throw new Error('題庫無法載入，請稍後再按「批次查答案」重試。');
            let rows=compareBatchQuestions(questions,createBatchIndex(entries),{subject:activeSubject,unit:scope});
            rows=await enrichRows(rows,entries);if(token!==version)return;
            if(mode==='recheck'){showRecheck(rows,warnings);return;}
            const labels={matched:'找到對應',review:'需要核對',unmatched:'尚未收錄'};
            $('batchResultSummary').textContent='共 '+rows.length+' 題：'+['matched','review','unmatched'].map(s=>labels[s]+' '+rows.filter(r=>r.status===s).length+' 題').join('・');
            $('batchResultList').innerHTML=rows.map(row=>'<li class="batch-result" data-batch-number="'+row.input.number+'" data-status="'+row.status+'"><div class="batch-result-heading"><h3>第 '+row.input.number+' 題</h3><span class="batch-state batch-state-'+row.status+'">'+labels[row.status]+'</span>'+imageBadge(row.input,row.references)+'</div><div class="batch-stem">'+esc(row.input.stem)+'</div>'+
                (row.answers.length?'<div class="batch-answer"><strong>正確答案</strong>'+row.answers.map(a=>'<p>'+esc(a)+'</p>').join('')+'</div>':'<p class="batch-reason">'+esc(row.reason)+'</p>')+
                row.notes.map(note=>'<p class="batch-note">'+esc(note)+'</p>').join('')+
                (row.references.length?'<div class="batch-candidates">'+row.references.map(ref=>'<a class="batch-question-link" href="'+esc(batchQuestionHref(ref))+'" target="_blank" rel="noopener noreferrer" data-subject="'+esc(ref.subject)+'" data-unit="'+esc(ref.unit)+'" data-question-id="'+ref.id+'">查看題庫：'+names[ref.subject]+' '+esc(ref.unit.toUpperCase())+' 第 '+ref.id+' 題 ↗<span class="sr-only">（開啟新分頁）</span>'+(ref.relation_status?'<small>'+esc(ref.relation_status==='confirmed'?'已核對的完整版本':'可能對應的完整版本')+'</small><small>'+esc(ref.question.slice(0,160))+'</small><small>'+esc(ref.relation_reason||'請核對題意、條件與選項。')+'</small>':'')+'</a>').join('')+'</div>':'')+details(row.input)+'</li>').join('');
            $('batchCoverage').textContent=warnings.length?'部分題庫尚未完整載入，本次結果可能不完整。'+warnings.join('；'):'答案依本次匯入的選項順序對應；需要核對的題目不會直接套用答案。';
            $('batchResults').hidden=false;status(warnings.length?'比對完成，請留意題庫載入提醒。':'比對完成。');
            $('batchResultsHeading').focus({preventScroll:true});$('batchResults').scrollIntoView({block:'start',behavior:'instant'});
        }catch(error){if(token===version)status(error.message||'比對未完成，請再試一次。',true);}
        finally{if(token===version){busy=false;sync();}}
    });
    $('batchNavBtn').addEventListener('click',()=>{refreshUnits();$('batchHeading').focus({preventScroll:true});});
    function setSubject(next){if(next===subject){refreshUnits();return;}subject=next;reset();$('batchHeading').textContent=(names[next]||'')+'批次查題';refreshUnits();}
    reset();return {setSubject};
}
