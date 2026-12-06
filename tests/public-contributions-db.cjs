const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const root=path.resolve(__dirname,'..');
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated;`);
 for(const f of ['schema.sql','migrations/20261017-collaboration-formats-units.sql','migrations/20261030-question-replacement.sql','migrations/20261201-public-contributions.sql'])await db.exec(fs.readFileSync(path.join(root,'backend',f),'utf8'));
 const catalog=path.join(root,'work/public-contribution-setup/catalog.sql');if(fs.existsSync(catalog))await db.exec(fs.readFileSync(catalog,'utf8'));
 const revision=(await db.query('select revision from public.public_contribution_catalog_state')).rows[0].revision;
 const make=(text,answer='甲')=>({question:text,type:'choice',options:['A. 甲','B. 乙'],correct_answer:answer,source_type:'單選'});
 const builtin=make('已存在的題目');
 await db.query(`insert into public.public_contribution_catalog values('os','u9','builtin',public.contribution_key($1,'signature'),public.contribution_key($1,'stem'),public.contribution_key($1,'structure'))`,[builtin]);
 await db.exec(fs.readFileSync(path.join(root,'backend/migrations/20261206-versioned-contribution-catalog.sql'),'utf8'));
 await db.exec('set role anon');
 await assert.rejects(()=>db.query('select public.submit_public_contribution($1,$2,$3,$4,$5,$6)',[randomUUID(),'os','u9',[make('禁止直接呼叫')],'a'.repeat(64),revision]),/permission denied/);
 await assert.rejects(()=>db.query('insert into public.public_contributed_questions(subject_id,unit_id,content,signature,stem_key,structure_key) values($1,$2,$3,$4,$5,$6)',['os','u9',builtin,'x','x','x']),/permission denied/);
 assert.equal((await db.query('select * from public.published_question_feed')).rows.length,0);
 await db.exec('reset role;set role service_role');
 const send=(rows,request=randomUUID(),client='a'.repeat(64),unit='u9')=>db.query('select public.submit_public_contribution($1,$2,$3,$4,$5,$6) result',[request,'os',unit,rows,client,revision]).then(r=>r.rows[0].result);
 const id=randomUUID(),newq=make('真正未收錄的題目');
 const first=await send([builtin,{...builtin,correct_answer:'乙'},newq,newq],id);
 assert.equal(first.added,1);assert.equal(first.duplicates,1);assert.equal(first.review,2);assert.equal(first.question_ids.length,1);
 assert.equal((await send([builtin,{...builtin,correct_answer:'乙'},newq,newq],id)).replayed,true);
 await assert.rejects(()=>send([make('不同請求')],id),/INVALID_RETRY/);
 await assert.rejects(()=>send([newq],randomUUID(),'a'.repeat(64),'treasure'),/INVALID_(UNIT|CONTENT)/);
 await assert.rejects(()=>db.query('select public.submit_public_contribution($1,$2,$3,$4,$5,$6)',[randomUUID(),'os','u9',[newq],'a'.repeat(64),'0'.repeat(64)]),/CATALOG_OUTDATED/);
 await assert.rejects(()=>send([{...newq,correct_answer:'不存在選項'}]),/INVALID_CONTENT/);
 await assert.rejects(()=>send([{...newq,source_type:'未知'}]),/INVALID_CONTENT/);
 await assert.rejects(()=>send([{...newq,extra:'private'}]),/INVALID_CONTENT/);
 await db.exec('reset role;set role anon');
 const feed=(await db.query('select * from public.published_question_feed')).rows;assert.equal(feed.length,1);assert.equal(feed[0].content.correct_answer,'甲');
 assert.equal((await db.query('select * from public.public_question_feed_counts()')).rows[0].question_count,1);
 await assert.rejects(()=>db.query('select * from public.public_contribution_batches'),/permission denied/);
 await db.exec('reset role;set role service_role');
 // 20 batches per client per hour, then reject without publishing anything.
 for(let i=0;i<19;i++)await send([builtin]);await assert.rejects(()=>send([make('不得越過額度')]),/CONTRIBUTION_LIMIT/);
 // 101 successful batches prune to 50, while all published questions survive.
 for(let i=0;i<81;i++)await send([make('保留題目 '+i)],randomUUID(),(i+1).toString(16).padStart(64,'0'));
 const count=(await db.query('select count(*)::int n from public.public_contribution_batches')).rows[0].n;
 assert.equal(count,50);assert.equal((await db.query('select count(*)::int n from public.public_contributed_questions')).rows[0].n,82);
 assert.equal((await db.query('select count(*)::int n from public.public_contributed_questions where batch_id is null')).rows[0].n,32);
 // Existing publication sequence is shared, so IDs cannot collide with later collaborative questions.
 await db.exec('reset role'); const max=(await db.query('select max(id) id from public.public_contributed_questions')).rows[0].id;
 assert.ok(Number((await db.query("select nextval('public.published_questions_id_seq') id")).rows[0].id)>Number(max));
 console.log('PASS public DB: restricted service RPC, exact/changed-answer/batch dedupe, idempotency, validation, anonymous read, limits, 101→50 history and retained questions');
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
