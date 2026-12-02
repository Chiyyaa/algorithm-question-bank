// Public question data only. This file is for the SQL console, never dist.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
(async()=>{
 const source=fs.readFileSync(path.join(root,'js/units.js'),'utf8');
 const {SUBJECTS}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const rows=[];
 for(const subject of SUBJECTS)for(const unit of subject.units.filter(u=>u.dataUrl)){
  const file=path.resolve(root,'js',unit.dataUrl);if(!file.startsWith(root+path.sep))throw Error('Invalid catalog path');
  for(const q of JSON.parse(fs.readFileSync(file,'utf8'))){
   const variants=[q,...(q.batch_variants||[]).map(v=>({...q,...v,question_aliases:[]}))];
   for(let i=0;i<variants.length;i++)for(const question of [variants[i].question,...(variants[i].question_aliases||[])]){
    const v=variants[i];rows.push({subject_id:subject.id,unit_id:unit.id,source_key:unit.id+':'+q.id+':'+i,content:{question,type:v.type,options:v.options||[],correct_answer:v.correct_answer}});
   }
  }
 }
 const files=[...new Set(SUBJECTS.flatMap(s=>s.units.filter(u=>u.dataUrl).map(u=>path.relative(root,path.resolve(root,'js',u.dataUrl)).split(path.sep).join('/'))))].sort();
 const revision=crypto.createHash('sha256').update(JSON.stringify(files.map(file=>[file,crypto.createHash('sha256').update(JSON.stringify(JSON.parse(fs.readFileSync(path.join(root,file),'utf8')))).digest('hex')]))).digest('hex');
 const values=JSON.stringify(rows).replace(/'/g,"''");
 const catalog=`-- Generated from current public question JSON. Source revision must match this release.\nbegin;\nselect pg_advisory_xact_lock(261201,1);\n-- Rebuild only comparison metadata; published questions are not deleted.\ndelete from public.public_contribution_catalog;\ninsert into public.public_contribution_catalog(subject_id,unit_id,source_key,signature,stem_key,structure_key) select distinct subject_id,unit_id,source_key,public.contribution_key(content,'signature'),public.contribution_key(content,'stem'),public.contribution_key(content,'structure') from jsonb_to_recordset('${values}'::jsonb) as x(subject_id text,unit_id text,source_key text,content jsonb) on conflict(subject_id,source_key,signature) do update set stem_key=excluded.stem_key,structure_key=excluded.structure_key;\ninsert into public.public_contribution_catalog_state(singleton,revision) values(true,'${revision}') on conflict(singleton) do update set revision=excluded.revision;\ncommit;\n`;
 const out=path.join(root,'work/public-contribution-setup');fs.mkdirSync(out,{recursive:true});
 fs.writeFileSync(path.join(out,'catalog.sql'),catalog);
 fs.writeFileSync(path.join(out,'setup.sql'),fs.readFileSync(path.join(root,'backend/migrations/20261201-public-contributions.sql'),'utf8')+'\n'+catalog);
 // SQL Editor can reject a large single query. Stage bounded chunks without
 // switching the active revision; the final transaction verifies every receipt.
 const parts=[];let group=[];
 for(const row of rows){if(group.length&&Buffer.byteLength(JSON.stringify([...group,row]))>580000){parts.push(group);group=[];}group.push(row);}if(group.length)parts.push(group);
 const prefix='catalog-update:'+revision+':',partDir=path.join(out,'parts-'+revision.slice(0,12));fs.mkdirSync(partDir,{recursive:true});
 const receipts=[];
 for(let i=0;i<parts.length;i++){
  const payload=JSON.stringify(parts[i]),hash=crypto.createHash('sha256').update(payload).digest('hex'),key=prefix+'receipt-'+i;receipts.push({key,hash});
  const sql=`-- Part ${i+1}/${parts.length+1}: comparison metadata only. Safe to retry.\nbegin;\nselect pg_advisory_xact_lock(261201,1);\ninsert into public.public_contribution_catalog(subject_id,unit_id,source_key,signature,stem_key,structure_key) select distinct subject_id,unit_id,'${prefix}'||source_key,public.contribution_key(content,'signature'),public.contribution_key(content,'stem'),public.contribution_key(content,'structure') from jsonb_to_recordset('${payload.replace(/'/g,"''")}'::jsonb) as x(subject_id text,unit_id text,source_key text,content jsonb) on conflict(subject_id,source_key,signature) do update set stem_key=excluded.stem_key,structure_key=excluded.structure_key;\ninsert into public.public_contribution_catalog values('__catalog_update__','u0','${key}','${hash}','${hash}','${hash}') on conflict(subject_id,source_key,signature) do nothing;\ncommit;\nselect '${i+1}/${parts.length+1} complete' as progress;\n`;
  if(Buffer.byteLength(sql)>600000)throw Error('SQL part too large');fs.writeFileSync(path.join(partDir,String(i+1).padStart(2,'0')+'.sql'),sql);
 }
 const proof=receipts.map(r=>`exists(select 1 from public.public_contribution_catalog where subject_id='__catalog_update__' and source_key='${r.key}' and signature='${r.hash}')`).join(' and ');
 const finish=`-- Final part: only run after all preceding parts report complete.\nbegin;\nselect pg_advisory_xact_lock(261201,1);\ndo $$ begin if not (${proof}) then raise exception 'UPDATE_PARTS_MISSING: run all preceding files first'; end if; end $$;\n-- Remove old comparison metadata and staging receipts; never touches questions/history.\ndelete from public.public_contribution_catalog where left(source_key,${prefix.length})<>'${prefix}' or subject_id='__catalog_update__';\nupdate public.public_contribution_catalog set source_key=substring(source_key from ${prefix.length+1});\ninsert into public.public_contribution_catalog_state(singleton,revision) values(true,'${revision}') on conflict(singleton) do update set revision=excluded.revision;\ncommit;\nselect revision,(select count(*) from public.public_contribution_catalog) as catalog_records from public.public_contribution_catalog_state;\n`;
 fs.writeFileSync(path.join(partDir,String(parts.length+1).padStart(2,'0')+'-finish.sql'),finish);
 fs.writeFileSync(path.join(out,'parts-manifest.json'),JSON.stringify({revision,directory:partDir,files:fs.readdirSync(partDir).filter(f=>f.endsWith('.sql')).sort()},null,2));
 console.log(JSON.stringify({catalogRecords:rows.length,revision,setup:'work/public-contribution-setup/setup.sql',bytes:Buffer.byteLength(catalog)}));
})();
