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
 console.log(JSON.stringify({catalogRecords:rows.length,revision,setup:'work/public-contribution-setup/setup.sql',bytes:Buffer.byteLength(catalog)}));
})();
