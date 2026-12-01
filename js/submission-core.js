// Shared, dependency-free rules for the public page and its Worker endpoint.
export const SUBJECT_IDS = ['algorithm','os'];
export function canonicalText(value) {
    return String(value??'').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,s=>'^'+[...s].map(c=>'⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)).join(''))
        .replace(/[₀₁₂₃₄₅₆₇₈₉]+/g,s=>'_'+[...s].map(c=>'₀₁₂₃₄₅₆₇₈₉'.indexOf(c)).join('')).normalize('NFKC').replace(/\s+/g,'');
}
export const optionText=value=>String(value??'').replace(/^\s*[A-L][.．、)）:]\s*/,'').trim();
export function stemText(value,fill=false) {
    let ordinal=0;
    const raw=fill?String(value).replace(/\[(?:__|\*\*)(\d+)(?:__|\*\*)\]|(?<![A-Za-z0-9_])_{3,}/g,(m,id)=>id?(ordinal=Math.max(ordinal,Number(id)),'[__'+id+'__]'):'[__'+(++ordinal)+'__]'):value;
    return canonicalText(raw);
}
export function answerTexts(content) {
    if(content.type==='fill_blank')return [canonicalText(content.correct_answer)];
    return [...new Set(String(content.correct_answer||'').split(/\r?\n/).filter(s=>s.trim()).map(s=>{
        const label=/^([A-L])[.．、)）]?$/.exec(s.trim());
        const match=label&&(content.options||[]).find(o=>new RegExp('^\\s*'+label[1]+'[.．、)）:]').test(o));
        return canonicalText(optionText(match||s.replace(/^\s*[-*•]\s*/,'')));
    }))].sort();
}
export function contentKeys(content) {
    const stem=stemText(content.question,content.type==='fill_blank');
    const options=(content.options||[]).map(o=>canonicalText(optionText(o))).sort();
    const structure=JSON.stringify([stem,content.type,options]);
    return {stem,structure,signature:JSON.stringify([stem,content.type,options,answerTexts(content)])};
}
export function cleanContribution(input) {
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['question','type','options','correct_answer','source_type'].includes(k)))throw Error('格式不符');
    const {question,type,options,correct_answer}=input;
    if(typeof question!=='string'||!question.trim()||question.length>10000||typeof correct_answer!=='string'||!correct_answer.trim()||correct_answer.length>10000||!['choice','fill_blank'].includes(type)||!Array.isArray(options)||options.length>12||options.some(o=>typeof o!=='string'||!o.trim()||o.length>2000))throw Error('格式不符');
    if(type==='fill_blank'&&options.length||type==='choice'&&options.length<2)throw Error('格式不符');
    const source_type=type==='fill_blank'?'填空':input.source_type;
    if(type==='choice'&&!['單選','複選'].includes(source_type))throw Error('格式不符');
    const result={question:question.trim(),type,options:options.map(o=>o.trim()),correct_answer:correct_answer.trim(),source_type};
    if(type==='choice') {
        const keys=options.map(o=>canonicalText(optionText(o))),answers=answerTexts(result);
        if(new Set(keys).size!==keys.length||!answers.length||answers.some(a=>!keys.includes(a))||source_type==='單選'&&answers.length!==1)throw Error('格式不符');
        result.correct_answer=answers.map(a=>optionText(options[keys.indexOf(a)])).join('\n');
    }
    return result;
}
export function bankVariants(row) {
    const variants=[row,...(row.batch_variants||[]).map(v=>({...row,...v,question_aliases:[]}))];
    return variants.flatMap(v=>[v,...(v.question_aliases||[]).map(question=>({...v,question}))]);
}
export function assessContributions(entries,bank) {
    const signatures=new Map(),stems=new Map(),seen=new Set(),batchStems=new Map();
    for(const entry of entries){try{const c=cleanContribution({...entry.content,source_type:entry.sourceKind==='multiple'?'複選':entry.sourceKind==='single'?'單選':'填空'}),k=contentKeys(c);if(!batchStems.has(k.stem))batchStems.set(k.stem,new Set());batchStems.get(k.stem).add(k.signature);}catch{ /* Invalid rows are reported separately. */ }}
    for(const row of bank)for(const variant of bankVariants(row)){
        const keys=contentKeys(variant);if(!signatures.has(keys.signature))signatures.set(keys.signature,[]);signatures.get(keys.signature).push(row);
        if(!stems.has(keys.stem))stems.set(keys.stem,[]);stems.get(keys.stem).push({row,keys});
    }
    return entries.map(entry=>{
        if(entry.error)return {...entry,kind:'invalid',reason:entry.error};
        let content;try{content=cleanContribution({...entry.content,source_type:entry.sourceKind==='multiple'?'複選':entry.sourceKind==='single'?'單選':'填空'});}catch{return {...entry,kind:'invalid',reason:'格式不符：正確答案無法對應選項或必要欄位不完整。'};}
        const keys=contentKeys(content),matches=signatures.get(keys.signature)||[],same=stems.get(keys.stem)||[];
        let kind,reason='';
        if(batchStems.get(keys.stem)?.size>1){kind='review';reason='同一批檔案中，相同題幹有不同選項或答案，無法直接新增。';}
        else if(matches.length&&same.some(v=>v.keys.structure===keys.structure&&v.keys.signature!==keys.signature)){kind='review';reason='原題庫存在不同答案，無法直接新增。';}
        else if(matches.length||seen.has(keys.signature))kind='duplicate';
        else if(same.length){kind='review';reason='相同題幹的選項或答案不同，無法直接新增。';}
        else {kind='new';seen.add(keys.signature);}
        return {...entry,content,kind,reason,matches};
    });
}
export function inferDestination(questions,bank) {
    const votes=new Map();
    for(const input of questions){
        const stem=stemText(input.stem,input.kind==='fill'),opts=input.options.map(o=>canonicalText(o.text)).sort();
        const units=new Set(bank.filter(row=>bankVariants(row).some(v=>stemText(v.question,v.type==='fill_blank')===stem&&JSON.stringify((v.options||[]).map(o=>canonicalText(optionText(o))).sort())===JSON.stringify(opts))).map(row=>row.subject+':'+row.unit));
        if(units.size===1){const key=[...units][0];votes.set(key,(votes.get(key)||0)+1);}
    }
    const ranked=[...votes].sort((a,b)=>b[1]-a[1]);
    if(!ranked.length||ranked[0][1]<Math.max(2,Math.ceil(questions.length*.6))||ranked[1]&&ranked[1][1]===ranked[0][1])return null;
    const [subject,unit]=ranked[0][0].split(':');return {subject,unit,evidence:ranked[0][1],total:questions.length};
}
