const fs=require('fs'),path=require('path'),assert=require('assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),read=f=>JSON.parse(fs.readFileSync(path.join(root,f),'utf8'));
 const mod=async f=>import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(root,f),'utf8')).toString('base64'));
 const {SUBJECTS}=await mod('js/units.js'),core=await mod('js/practice-core.js'),batch=await mod('js/batch-core.js'),curation=await mod('js/question-curation.js');
 const registry=read('data/shared-bank-integration.json');assert.equal(registry.records.length,117);let aliases=0;
 for(const r of registry.records){const unit=SUBJECTS.find(s=>s.id===r.subject).units.find(u=>u.id===r.unit),rows=read(path.posix.normalize('js/'+unit.dataUrl)),q=rows.find(q=>q.id===r.id);assert.ok(q);assert.equal(q.shared_question,undefined);assert.equal(q.user_answer,undefined);for(const key of ['question','type','options','correct_answer'])assert.deepEqual(q[key],r.expected[key]);
  const legacy={...r.expected,id:r.id,shared_question:true};assert.equal(curation.omitIntegratedSharedBank([legacy],registry,r.subject,r.unit).length,0);
  assert.equal(curation.omitIntegratedSharedBank([{...legacy,correct_answer:legacy.correct_answer+' changed'}],registry,r.subject,r.unit).length,1);
  assert.equal(curation.omitIntegratedSharedBank([{...legacy,id:999999999}],registry,r.subject,r.unit).length,1);
  assert.equal(curation.omitIntegratedSharedBank([{...legacy,replacement_question:true}],registry,r.subject,r.unit).length,1);
  const index=batch.createBatchIndex([{...q,subject:r.subject,unit:r.unit}]);
  for(const stem of [q.question,...q.question_aliases||[]]){const options=(q.options||[]).map((o,i)=>({label:String.fromCharCode(65+i),text:batch.stripBatchOption(o)}));const input={number:1,kind:q.type==='fill_blank'?'fill':/複選|多選/.test(q.source_type||'')||q.correct_answer.includes('\n')?'multiple':'single',stem,options,blankCount:index[0]?.blanks||0,issues:[]};const a=batch.compareBatchQuestions([input],index,{subject:r.subject,unit:r.unit})[0];assert.notEqual(a.status,'unmatched',r.subject+' '+r.unit+' '+r.id+' '+stem);aliases++;}
 }
 const u10=read('data/os-u10.json');assert.equal(u10.length,150);assert.equal(new Set(u10.map(q=>q.id)).size,150);assert.equal(core.buildPracticePool(u10,'os','u10').length,150);for(const type of ['單選','複選','填空'])assert.equal(u10.filter(q=>q.source_type===type).length,50);
 for(const s of SUBJECTS)for(const u of s.units.filter(u=>u.dataUrl))assert.equal(read(path.posix.normalize('js/'+u.dataUrl)).length,u.questionCount,s.id+' '+u.id);
 let bilingual=0,disputed=0;
 for(const unit of ['u7','u8']){
  const rows=read('data/os-'+unit+'.json'),index=batch.createBatchIndex(rows.map(q=>({...q,subject:'os',unit})));
  for(const q of rows){const stems=q.question.split('\n');if(stems.length!==2||!/[\u4e00-\u9fff]/.test(stems[0])||/[\u4e00-\u9fff]/.test(stems[1]))continue;
   for(const stem of stems){const v=q.batch_variants?.find(v=>v.question===stem)||q;
    const input={number:1,stem,kind:q.type==='fill_blank'?'fill':/複選|多選/.test(q.source_type)?'multiple':'single',options:v.options.map((text,i)=>({label:String.fromCharCode(65+i),text:batch.stripBatchOption(text)})),blankCount:new Set([...stem.matchAll(/\[__(\d+)__\]/g)].map(m=>m[1])).size,issues:[]};
    const result=batch.compareBatchQuestions([input],index,{subject:'os',unit})[0];
    if(q.type==='disputed'){assert.equal(result.status,'review');assert.ok(result.references.some(r=>r.id===q.id));disputed++;}
    else{assert.equal(result.status,'matched',unit+' '+q.id+' '+stem+' '+result.reason);assert.ok(result.references.some(r=>r.id===q.id),unit+' '+q.id);bilingual++;}
    if(q.type==='choice'){const changed={...input,options:input.options.map((o,i)=>i?o:{...o,text:o.text+' DIFFERENT'})};assert.notEqual(batch.compareBatchQuestions([changed],index,{subject:'os',unit})[0].status,'matched');}
   }
  }
 }
 console.log('PASS Chinese-only/English-only -> same combined OS question: '+bilingual+' reliable matches; '+disputed+' disputed versions remain review; differing options never auto-resolve');
 console.log('PASS 117 integrated IDs/content/provenance, '+aliases+' original/bilingual aliases, unchanged/changed/new/overlay distinction; U10 150 questions all eligible for practice');
})().catch(e=>{console.error(e);process.exitCode=1});
