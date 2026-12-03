const fs=require('node:fs'),assert=require('node:assert/strict');
const fixture=require('./fixtures/algorithm-u9-u10-source.json');
const loadModule=async name=>import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('js/'+name,'utf8')).toString('base64'));
(async()=>{
 const practice=await loadModule('practice-core.js'),batch=await loadModule('batch-core.js');
 const banks={L9:JSON.parse(fs.readFileSync('data/algorithm-u9.json')),L10:JSON.parse(fs.readFileSync('data/algorithm-u10.json'))};
 const subjects=await loadModule('units.js'),algorithm=subjects.SUBJECTS.find(s=>s.id==='algorithm');
 assert.equal(algorithm.defaultUnit,'u8');assert.deepEqual(Array.from(practice.practiceUnits('algorithm')),['u7','u8','u9','u10']);
 for(const old of fixture.original_u9){const actual=banks.L9.find(q=>q.id===old.id);assert(actual);for(const key of ['id','question','options','correct_answer','source_type','source_id'])assert.deepEqual(actual[key],old[key],'Original U9 field changed: '+old.id+' '+key)}
 for(const unit of ['L9','L10']){
  const bank=banks[unit],unitId='u'+unit.slice(1),unitMeta=algorithm.units.find(u=>u.id===unitId);
  assert.equal(bank.length,60);assert.equal(new Set(bank.map(q=>q.id)).size,60);assert.equal(unitMeta.questionCount,60);assert.equal(unitMeta.dataUrl,'../data/algorithm-'+unitId+'.json');
  const kinds=Object.fromEntries(['單選','複選','填空'].map(kind=>[kind,bank.filter(q=>q.source_type===kind).length]));assert.deepEqual(kinds,{單選:20,複選:20,填空:20});
  const pool=practice.buildPracticePool(bank,'algorithm',unitId);assert.equal(pool.length,60,'Every source question must be eligible');
  for(const count of [15,30,'all']){const session=practice.createPractice(pool,'algorithm',unitId,count);assert.equal(session.items.length,count==='all'?60:count);assert.equal(new Set(session.items.map(q=>q.id)).size,session.items.length)}
  const entries=bank.map(q=>({...q,subject:'algorithm',unit:unitId})),index=batch.createBatchIndex(entries);
  for(const mapped of fixture.expected.filter(q=>q.unit===unit)){
   const source=mapped.source,q=bank.find(q=>q.id===mapped.site_id);
   assert(q);assert.equal(q.question,source.q);assert.equal(q.source_site_question_id,source.bookmarkId);assert.equal(q.source_snapshot_generated_at,fixture.snapshot_generated_at);
   const labels=source.opts.length?(source.a.match(/[A-H]/g)||[]).map(k=>k.charCodeAt(0)-65):[];
   const expected=source.opts.length?labels.map(i=>source.opts[i].replace(/^\s*[A-H][.．、)）:：]\s*/,'').trim()).join('\n'):source.a;
   assert.equal(q.correct_answer,expected);assert.equal(q.options.length,source.opts.length);
   source.opts.forEach((o,i)=>assert.equal(q.options[i].replace(/^\s*[A-H][.．、)）:：]\s*/,''),o.replace(/^\s*[A-H][.．、)）:：]\s*/,'')));
   const prepared=pool.find(p=>p.id===q.id);assert.equal(practice.gradePracticeQuestion(prepared,prepared.kind==='fill'?source.a.split('/'):labels),true);
   const input={number:q.id,kind:source.opts.length?(source.type==='單選題'?'single':'multiple'):'fill',stem:source.q,options:source.opts.map((text,i)=>({label:String.fromCharCode(65+i),text})),blankCount:source.opts.length?0:source.a.split('/').length,issues:[]};
   const result=batch.compareBatchQuestions([input],index,{subject:'algorithm',unit:unitId})[0];assert.equal(result.status,'matched',unit+' #'+q.id+' must be searchable from original source');assert.equal(result.answers.length,source.opts.length?labels.length:source.a.split('/').length);
  }
 }
 const valid={id:999,type:'fill_blank',question:'____ / ____',correct_answer:'a/b',fill_answers:['a','b']};assert.equal(practice.buildPracticePool([valid],'algorithm','u10').length,1);assert.equal(practice.buildPracticePool([{...valid,fill_answers:['b','a']}],'algorithm','u10').length,0);assert.equal(practice.buildPracticePool([{...valid,fill_answers:['a']}],'algorithm','u10').length,0);
 assert.notEqual(practice.normalizePracticeAnswer('O(n)'),practice.normalizePracticeAnswer('o(n)'));assert.notEqual(practice.normalizePracticeAnswer('Ω(n)'),practice.normalizePracticeAnswer('ω(n)'));
 for(const unit of ['u7','u8'])assert(practice.buildPracticePool(JSON.parse(fs.readFileSync('data/algorithm-'+unit+'.json')),'algorithm',unit).length>=30);
 console.log('PASS 120 source questions: text/options/answers/IDs, unchanged 53 legacy questions, exact type counts, practice 15/30/all and original-source batch matching');
})().catch(e=>{console.error(e);process.exitCode=1});
