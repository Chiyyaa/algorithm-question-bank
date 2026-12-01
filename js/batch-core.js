export function normalizeBatchText(value) {
    return String(value??'').replace(/²/g,'^2').replace(/³/g,'^3').normalize('NFKC')
        .replace(/[−–]/g,'-').replace(/\[(?:__|\*\*)(\d+)(?:__|\*\*)\]/g,'[__$1__]').replace(/\s+/g,'');
}
// Canonicalize fill fields only; array indices such as A[3] and mathematical tokens stay intact.
function normalizeBatchStem(value,fill) {
    if(!fill)return normalizeBatchText(value);
    let ordinal=0;
    const text=String(value??'').replace(/\[(?:__|\*\*)(\d+)(?:__|\*\*)\]|(?<![A-Za-z0-9_])\[([1-9]\d*)\]|_{3,}/g,(token,wrapped,plain)=>{
        if(wrapped||plain){const id=Number(wrapped||plain);ordinal=Math.max(ordinal,id);return '[__'+id+'__]';}
        return '[__'+(++ordinal)+'__]';
    });
    return normalizeBatchText(text);
}
export function stripBatchOption(value){return String(value??'').replace(/^\s*(?:[A-Ha-h][.．、:)）]\s*|[1-9][.．、:)）]\s+)/,'').trim();}
const blankCount=text=>new Set([...String(text).matchAll(/\[(?:__|\*\*)(\d+)(?:__|\*\*)\]/g)].map(m=>m[1])).size;
function grams(value){const result=new Set();for(let i=0;i<value.length-1;i++)result.add(value.slice(i,i+2));return result;}
function similarity(a,b){if(a===b)return 1;if(!a.size||!b.size)return 0;let shared=0;for(const g of a)if(b.has(g))shared++;return 2*shared/(a.size+b.size||1);}
function threadModels(text){return [...String(text).matchAll(/\b(many|one)\s*-?\s*to\s*-?\s*(many|one)\b/gi)].map(m=>m[1].toLowerCase()+'-to-'+m[2].toLowerCase()).sort();}
function compatibleModels(a,b){const first=threadModels(a),second=threadModels(b);return !first.length||!second.length||JSON.stringify([...new Set(first)])===JSON.stringify([...new Set(second)]);}
export function createBatchIndex(entries){
    return entries.filter(e=>e&&['algorithm','os'].includes(e.subject)&&/^u\d+$/.test(e.unit)&&Number.isSafeInteger(e.id)&&e.id>0&&typeof e.question==='string').flatMap(entry=>{
        const variants = Array.isArray(entry.batch_variants) ? entry.batch_variants.filter(variant =>
            variant && typeof variant.question === 'string' && Array.isArray(variant.options) &&
            variant.options.length === entry.options?.length && variant.options.every(option => typeof option === 'string') &&
            typeof variant.correct_answer === 'string') : [];
        return [entry, ...variants.map(variant => ({...entry, question:variant.question, options:variant.options,
            correct_answer:variant.correct_answer, question_aliases:[], originalEntry:entry}))].map(e=>{
        const stem=normalizeBatchStem(e.question,e.type==='fill_blank'),options=(e.options||[]).map(stripBatchOption).map(normalizeBatchText);
        return {...e,normalizedStem:stem,normalizedStems:[stem,...(Array.isArray(e.question_aliases)?e.question_aliases.filter(s=>typeof s==='string'&&s.trim()).map(s=>normalizeBatchStem(s,e.type==='fill_blank')):[])],normalizedOptions:options,grams:grams(stem.toLowerCase()),blanks:blankCount(stem)};
        });
    });
}
function distinctReferences(entries) {
    const seen = new Set();
    return entries.map(entry => entry.originalEntry || entry).filter(entry => {
        const key = entry.subject + ':' + entry.unit + ':' + entry.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).slice(0,3);
}
export function batchQuestionHref(entry){
    return './?subject='+encodeURIComponent(entry.subject)+'&unit='+encodeURIComponent(entry.unit)+'&question='+encodeURIComponent(entry.id);
}
function sameOptions(input,entry){
    const a=input.options.map(o=>normalizeBatchText(o.text));
    return a.length===entry.normalizedOptions.length&&new Set(a).size===a.length&&new Set(entry.normalizedOptions).size===a.length&&
        JSON.stringify([...a].sort())===JSON.stringify([...entry.normalizedOptions].sort());
}
function answerFor(input,entry){
    if(entry.type==='disputed'||entry.image||entry.options_status==='known_options_only'||typeof entry.correct_answer!=='string'||!entry.correct_answer.trim())return null;
    if(input.kind==='fill'){
        if(entry.type!=='fill_blank'||entry.blanks!==input.blankCount||!input.blankCount)return null;
        const raw=entry.correct_answer.trim(),lines=raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
        let answers;
        if(input.blankCount===1)answers=[raw];
        else if(lines.length===input.blankCount&&lines.every((s,i)=>new RegExp('^[（(]'+(i+1)+'[）)]').test(s)))answers=lines.map(s=>s.replace(/^[（(]\d+[）)]\s*/,''));
        else if(raw.split('/').length===input.blankCount)answers=raw.split('/').map(s=>s.trim());
        else return null;
        if(answers.some(a=>!a))return null;
        return {expectedResponse:{kind:'fill',values:answers},lines:answers.map((a,i)=>'第 '+(i+1)+' 格：'+a),signature:JSON.stringify(answers.map(normalizeBatchText))};
    }
    if(entry.type!=='choice'||!sameOptions(input,entry))return null;
    if((/單選/.test(entry.source_type||entry.source_response_type||'')&&input.kind!=='single')||(/多選|複選/.test(entry.source_type||entry.source_response_type||'')&&input.kind!=='multiple'))return null;
    const parts=entry.correct_answer.split(/\r?\n/).map(s=>stripBatchOption(s.replace(/^\s*[-*•]\s*/,''))).filter(Boolean);
    const keys=[...new Set(parts.map(normalizeBatchText))];
    if(!keys.length||keys.some(key=>!entry.normalizedOptions.includes(key))||(input.kind==='single'&&keys.length!==1))return null;
    const selected=input.options.map((o,i)=>({o,i})).filter(({o})=>keys.includes(normalizeBatchText(o.text)));
    if(selected.length!==keys.length)return null;
    return {expectedResponse:{kind:input.kind,values:selected.map(({i})=>i)},lines:selected.map(({o})=>o.label+'．'+o.text),signature:JSON.stringify(selected.map(({i})=>i))};
}
export function compareBatchQuestions(questions,index,{subject,unit='all'}={}){
    const eligible=index.filter(e=>e.subject===subject&&(unit==='all'||e.unit===unit));
    return questions.map(input=>{
        const stem=normalizeBatchStem(input.stem,input.kind==='fill');
        const same=eligible.filter(e=>(e.normalizedStems||[e.normalizedStem]).includes(stem));
        const exact=same.filter(e=>input.kind==='fill'?!e.normalizedOptions.length&&e.blanks===input.blankCount:sameOptions(input,e));
        const validInput=!input.issues.length&&input.stem&&(!input.options.length||new Set(input.options.map(o=>normalizeBatchText(o.text))).size===input.options.length)&&new Set(input.options.map(o=>o.label)).size===input.options.length;
        if(validInput&&exact.length){
            const resolved=exact.map(e=>answerFor(input,e));
            if(resolved.every(Boolean)&&new Set(resolved.map(a=>a.signature)).size===1){
                const notes=[...new Set(exact.map(e=>e.answer_note||'').filter(Boolean))];
                const responseSignatures=resolved.map(a=>JSON.stringify(a.expectedResponse.kind==='fill'?a.expectedResponse.values.map(normalizeRecheckAnswer):a.expectedResponse.values));
                return {input,status:'matched',expectedResponse:new Set(responseSignatures).size===1?resolved[0].expectedResponse:null,answers:resolved[0].lines,notes,references:distinctReferences(exact),reason:''};
            }
        }
        const inputGrams=grams(stem.toLowerCase());
        const ranked=(same.length?same:eligible.filter(e=>compatibleModels(input.stem,e.question))).map(e=>({entry:e,score:(e.normalizedStems||[e.normalizedStem]).includes(stem)?1:similarity(inputGrams,e.grams)}))
            .filter(e=>e.score>=(stem.length<12?.8:.56)).sort((a,b)=>b.score-a.score||a.entry.unit.localeCompare(b.entry.unit)||a.entry.id-b.entry.id)
            .map(e=>e.entry);
        const candidates = distinctReferences([...exact, ...ranked]);
        let reason=input.issues.length?input.issues.join('；'):!validInput?'匯入題目的選項代號、內容重複或題幹不完整，請核對原始檔案。':exact.some(e=>e.type==='disputed')?'題庫原標準答案有爭議，請開啟題庫查看提醒。':exact.some(e=>e.options_status==='known_options_only')?'題庫尚未確認完整選項，暫不自動套用答案。':exact.some(e=>e.image)?'題庫題目含圖片，請開啟題庫核對完整內容。':exact.some(e=>(/單選/.test(e.source_type||e.source_response_type||'')&&input.kind!=='single')||(/多選|複選/.test(e.source_type||e.source_response_type||'')&&input.kind!=='multiple'))?'匯入檔案與題庫的單選／多選題型不同，請核對原始題型。':exact.length?(exact.map(e=>answerFor(input,e)).every(Boolean)?'題庫存在不同答案版本，請人工核對。':'題庫答案無法完整對應本次選項或填空格式，請開啟題庫核對。'):same.length?'題幹相同，但選項內容、數量或填空格數不同。':'找到相近題目，請核對數值、條件與選項。';
        if(!candidates.length)reason=input.issues.length?reason+'；目前沒有可對應的題庫題目。':'目前沒有找到可可靠對應的題目。';
        return {input,status:candidates.length?'review':'unmatched',answers:[],notes:[],references:candidates,reason};
    });
}

// Recheck only reliable exact matches. Unknown and unsaved responses never count as correct.
export function normalizeRecheckAnswer(value) {
    return String(value ?? '').replace(/²/g,'^2').replace(/³/g,'^3').normalize('NFKC')
        .replace(/[−–]/g,'-').replace(/[，、]/g,',').trim()
        .replace(/\s*([,;=+*\/()\[\]{}<>^])\s*/g,'$1').replace(/\s+/g,' ');
}
export function checkBatchResponses(rows, {incomplete=false}={}) {
    return rows.map(row => {
        const reason = incomplete ? '題庫載入不完整，暫不判定對錯，請重新檢查。'
            : row.status !== 'matched' || !row.expectedResponse ? row.reason || '無法可靠對應題庫答案。'
            : row.input.response?.state === 'invalid' ? '檔案保存了多個單選答案，請核對原始檔案。'
            : row.input.response?.state === 'partial' ? '部分填空沒有保存作答，無法完整核對。'
            : row.input.response?.state !== 'saved' ? '沒有讀取到已保存的作答；可能尚未作答，或下載的 HTML 沒有保留勾選／輸入內容。' : '';
        if (reason) return {...row,checkStatus:'unverified',reason};
        const actual = row.input.response.values, expected = row.expectedResponse;
        if (!Array.isArray(actual) || actual.length === 0 || expected.kind !== row.input.kind ||
            (expected.kind === 'fill' ? actual.length !== expected.values.length || actual.some(v=>typeof v!=='string'||!v.trim()) :
             actual.some(i=>!Number.isInteger(i)||i<0||i>=row.input.options.length) || new Set(actual).size!==actual.length || row.input.kind==='single'&&actual.length!==1))
            return {...row,checkStatus:'unverified',reason:'保存的作答欄位格式不完整，請核對原始檔案。'};
        const correct = expected.kind === 'fill'
            ? actual.every((value,i)=>normalizeRecheckAnswer(value)===normalizeRecheckAnswer(expected.values[i]))
            : JSON.stringify([...actual].sort((a,b)=>a-b)) === JSON.stringify([...expected.values].sort((a,b)=>a-b));
        return {...row,checkStatus:correct?'correct':'incorrect',reason:''};
    });
}
