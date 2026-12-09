const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),out=path.join(root,'dist'),manifest=require('../static-assets.json');
(async()=>{
const metadata=JSON.parse(fs.readFileSync(path.join(out,'deployment.json'),'utf8'));const routeFiles=['BeMYaeweareaespa','algorithm-Karina','os-Ningning','english-Giselle'].map(r=>r+'/index.html');const publicOutput=[...manifest,...routeFiles];assert.equal(metadata.files,publicOutput.length);for(const file of routeFiles){const bytes=fs.readFileSync(path.join(out,file));assert.match(bytes.toString(),/<base href="\.\.\/">/);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),metadata.sha256[file]);}assert.ok(publicOutput.length+2<=20000);
for(const file of manifest){const bytes=fs.readFileSync(path.join(out,file));assert.ok(bytes.length<=25*1024*1024,file);assert.deepEqual(bytes,fs.readFileSync(path.join(root,file)));assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),metadata.sha256[file]);if(file.endsWith('.json'))JSON.parse(bytes);}
assert.ok(!manifest.some(f=>/^(backend|tests|music|work|node_modules)\//.test(f)||/\.env|reference-bank-audit|(?:^|\/)(?:essentials|notice|music)\.(?:js|css)$|exam-essentials/.test(f)));
assert.ok(!manifest.some(file=>file.includes('os-treasure')));
for(const file of publicOutput.filter(f=>f.endsWith('.html')))assert.match(fs.readFileSync(path.join(out,file),'utf8'),/rel="icon"[^>]+site-icon\.jpg/);
let refs=0;
for(const file of manifest.filter(f=>/\.(?:js|css|html)$/.test(f))){const text=fs.readFileSync(path.join(out,file),'utf8');const patterns=file.endsWith('.html')?[/\b(?:src|href)=["']([^"']+)["']/g]:file.endsWith('.css')?[/url\(["']?([^\s)'";]+)["']?\)/g]:[/\bfrom\s*["']([^"']+)["']/g,/new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g];
for(const re of patterns)for(const match of text.matchAll(re)){const spec=match[1];if(/^(?:https?:|#|data:|mailto:)/.test(spec))continue;assert.ok(!spec.startsWith('/'),file+' uses root absolute reference');for(const base of ['https://unit.test/','https://unit.test/algorithm-question-bank/']){const url=new URL(spec,new URL(file,base));assert.ok(url.href.startsWith(base),file+' escapes deployment base');let target=decodeURIComponent(url.pathname.slice(new URL(base).pathname.length));if(target.endsWith('/')&&file.endsWith('.js'))assert.ok(manifest.some(f=>f.startsWith(target)),file+' -> '+target);else{if(!target||target.endsWith('/'))target+='index.html';assert.ok(publicOutput.includes(target),file+' -> '+target);}refs++;}}
if(file==='index.html'){assert.match(text,/releases\/download\/v2026\.11\.24-coursereader\/CourseReader_Windows\.zip/);assert.doesNotMatch(text,/id="(?:bgMusic|musicToggleBtn|siteNotice|essentialsNavBtn)"/);assert.doesNotMatch(text,/id="duelNavBtn"|共用題目請登入題庫協作提交/);assert.doesNotMatch(text,/<a class="nav-btn" href="\.\/collaborate.html">/);assert.match(text,/id="sidebarSchedule"/);}}
const core=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(root,'js/storage-migration.js'),'utf8')).toString('base64'));
const memory=()=>{const m=new Map();return{get length(){return m.size},key:i=>[...m.keys()][i],getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v)}};
const old=memory();old.setItem('question_bank_answers_shown_v1','true');old.setItem('question_bank_user_questions_v1_os_u3','[{"question":"private fixture"}]');old.setItem('question_bank_collaboration_session_v1','DO-NOT-EXPORT');old.setItem('question_bank_duel_v1','DO-NOT-EXPORT');
const backup=core.exportBackup(old,'https://old.test');assert.equal(backup.entries.length,2);assert.doesNotMatch(JSON.stringify(backup),/DO-NOT-EXPORT/);
const next=memory();next.setItem('question_bank_answers_shown_v1','false');assert.deepEqual(core.importBackup(next,backup),{imported:1,skipped:1,failed:0});assert.equal(next.getItem('question_bank_answers_shown_v1'),'false');assert.equal(old.length,4);
for(const key of ['question_bank_collaboration_session_v1','__proto__','sb-auth-token'])assert.throws(()=>core.validateBackup({...backup,entries:[{key,value:'x'}]}));assert.throws(()=>core.validateBackup({...backup,entries:[backup.entries[0],backup.entries[0]]}));assert.equal(core.importBackup({getItem:()=>null,setItem:()=>{throw Error('quota')}},backup).failed,2);
const imageSource=fs.readFileSync(path.join(root,'js/asset-paths.js'),'utf8');for(const base of ['https://worker.test/js/asset-paths.js','https://pages.test/algorithm-question-bank/js/asset-paths.js']){const image=await import('data:text/javascript;base64,'+Buffer.from(imageSource.replaceAll('import.meta.url',JSON.stringify(base))).toString('base64'));for(const value of ['../images/os-u6-rr.png','https://chiyyaa.github.io/algorithm-question-bank/images/os-u6-rr.png'])assert.equal(image.localImageUrl(value),new URL('../images/os-u6-rr.png',base).href);for(const value of ['https://evil.test/a.png','../images/../secret.png','javascript:alert(1)','../images/a.png?x=1'])assert.equal(image.localImageUrl(value),null);}
const config=JSON.parse(fs.readFileSync(path.join(root,'wrangler.jsonc'),'utf8'));assert.equal(config.assets.directory,'./dist');assert.deepEqual(config.assets.run_worker_first,config.vars.SITE_GUARD_ENABLED==='true'?['/*']:['/api/contributions/*','/api/accounts/*','/api/public-bank/*']);assert.equal(config.main,'worker/submissions.js');assert.equal(config.observability.logs.persist,true);assert.equal(config.observability.logs.invocation_logs,false);for(const key of ['d1_databases','kv_namespaces','r2_buckets','durable_objects'])assert.equal(config[key],undefined);assert.match(fs.readFileSync(path.join(root,'js/practice-core.js'),'utf8'),/OS_PRACTICE_UNITS = Object\.freeze\(\['u6', 'u7', 'u8', 'u9', 'u10'\]\)/);
// Shared batch rules: aliases, reordered choices and fill fields must preserve conditions in both subjects.
const batchCore=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(root,'js/batch-core.js'),'utf8')).toString('base64'));
assert.deepEqual(batchCore.createBatchIndex([{id:1,subject:'os',unit:'treasure',type:'choice',question:'retired',options:[],correct_answer:'x'}]),[]);
for(const subject of ['algorithm','os']){
 const entry={id:1,subject,unit:'u9',type:'choice',source_type:'單選',question:'主題 記憶體大小是 16 GB？',question_aliases:['記憶體大小是 16 GB？'],options:['A. 16','B. 32'],correct_answer:'16'};
 const input={number:1,kind:'single',stem:'記憶體大小是 16 GB？',options:[{label:'A',text:'32'},{label:'B',text:'16'}],blankCount:0,issues:[]};
 const compare=(q,entries=[entry])=>batchCore.compareBatchQuestions([q],batchCore.createBatchIndex(entries),{subject,unit:'u9'})[0];
 assert.equal(compare(input).status,'matched');assert.deepEqual(compare(input).answers,['B．16']);
 assert.notEqual(compare({...input,stem:'記憶體大小是 32 GB？'}).status,'matched');
 assert.notEqual(compare({...input,options:[...input.options,{label:'C',text:'64'}]}).status,'matched');
 assert.notEqual(compare({...input,issues:['含圖片／圖表']}).status,'matched');
 assert.equal(compare(input,[entry,{...entry,id:2,correct_answer:'32'}]).status,'review');
 assert.equal(compare(input,[{...entry,subject:subject==='os'?'algorithm':'os'}]).status,'unmatched');
 const fill={...entry,type:'fill_blank',question:'A[3] = ____________；A[7] = ____________',question_aliases:[],options:[],correct_answer:'14/88'};
 const fields={number:2,kind:'fill',stem:'A[3] = [__1__]；A[7] = [__2__]',options:[],blankCount:2,issues:[]};
 assert.equal(compare(fields,[fill]).status,'matched');assert.deepEqual(compare(fields,[fill]).answers,['第 1 格：14','第 2 格：88']);
 assert.notEqual(compare({...fields,stem:fields.stem.replace('A[3]','A[4]')},[fill]).status,'matched');
 assert.notEqual(compare({...fields,blankCount:1},[fill]).status,'matched');
 const literal={...fill,question:'__init__ [__1__]',correct_answer:'x'};
 assert.equal(batchCore.createBatchIndex([literal])[0].blanks,1);
}
for(const unit of ['u8','u9']){
 const rows=JSON.parse(fs.readFileSync(path.join(root,'data/os-'+unit+'.json'),'utf8'));
 for(const q of rows.filter(q=>q.source_id?.includes('-20261130-'))){assert.ok(q.question_aliases?.length);assert.ok(q.question_aliases.some(alias=>alias!==q.question));}
}
const apiSource=fs.readFileSync(path.join(root,'js/collaboration-api.js'),'utf8');
const retiredAPI=await import('data:text/javascript;base64,'+Buffer.from(apiSource.replace(/^import[^\n]+/, 'const config={enabled:true,url:"https://fixture.supabase.co",publishableKey:"sb_publishable_fixture"};')).toString('base64'));
assert.deepEqual(await retiredAPI.loadPublishedQuestions('os','treasure'),[]);assert.deepEqual(await retiredAPI.loadQuestionReplacements('os','treasure'),[]);
assert.match(apiSource,/unit_id:'neq\.treasure'/);assert.match(apiSource,/collaboration_units\?[^']*unit_id=neq\.treasure/);
console.log('PASS shared batch aliases, option remapping, math/index/number distinctions, fill groups, conflicting answers, image caution and subject isolation');
console.log('PASS '+manifest.length+' public assets; '+refs+' root/subpath references; JSON/hash/limits; credential isolation; backup conflicts and quota; image compatibility; maintenance and gift download');
})().catch(e=>{console.error(e);process.exitCode=1});
