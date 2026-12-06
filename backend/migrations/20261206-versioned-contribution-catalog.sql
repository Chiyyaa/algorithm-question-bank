-- One-time, additive migration. Existing questions/history and the active catalog survive.
begin;
select pg_advisory_xact_lock(261201,1);
create table public.public_catalog_versions (
 revision text primary key check(revision ~ '^[0-9a-f]{64}$'),
 expected_hashes text[] not null, input_count integer not null check(input_count between 1 and 50000),
 receipts jsonb not null default '{}', ready boolean not null default false,
 record_count integer not null default 0 check(not ready or record_count>0), created_at timestamptz not null default now(), ready_at timestamptz
);
create table public.public_catalog_entries (
 catalog_revision text not null references public.public_catalog_versions(revision),
 subject_id text not null check(subject_id in ('algorithm','os')),
 unit_id text not null, source_key text not null,
 signature text not null, stem_key text not null, structure_key text not null,
 primary key(catalog_revision,subject_id,source_key,signature)
);
create index public_catalog_signature on public.public_catalog_entries(catalog_revision,subject_id,signature);
create index public_catalog_stem on public.public_catalog_entries(catalog_revision,subject_id,stem_key);
alter table public.public_catalog_versions enable row level security;
alter table public.public_catalog_entries enable row level security;
revoke all on public.public_catalog_versions,public.public_catalog_entries from public,anon,authenticated,service_role;
grant select on public.public_catalog_versions,public.public_catalog_entries to service_role;
-- Bridge the deployed legacy revision before replacing the submission RPC.
do $$ begin
 if not exists(select 1 from public.public_contribution_catalog_state where revision ~ '^[0-9a-f]{64}$')
 or not exists(select 1 from public.public_contribution_catalog where subject_id in ('algorithm','os') and source_key not like 'catalog-update:%')
 then raise exception 'CURRENT_CATALOG_REQUIRED'; end if;
end $$;
insert into public.public_catalog_versions(revision,expected_hashes,input_count)
 select revision,array[]::text[],(select count(*) from public.public_contribution_catalog where subject_id in ('algorithm','os') and source_key not like 'catalog-update:%')
 from public.public_contribution_catalog_state;
insert into public.public_catalog_entries
 select s.revision,c.subject_id,c.unit_id,c.source_key,c.signature,c.stem_key,c.structure_key
 from public.public_contribution_catalog c cross join public.public_contribution_catalog_state s
 where c.subject_id in ('algorithm','os') and c.source_key not like 'catalog-update:%';
update public.public_catalog_versions v set ready=true,ready_at=now(),record_count=(select count(*) from public.public_catalog_entries e where e.catalog_revision=v.revision);

create function public.public_catalog_status(p_revision text) returns jsonb
language sql security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('revision',revision,'ready',ready,'records',record_count,'input_count',input_count)
 from public.public_catalog_versions where revision=p_revision),jsonb_build_object('revision',p_revision,'ready',false));
$$;
create function public.begin_public_catalog(p_revision text,p_hashes text[],p_input_count integer) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='8s' as $$
declare v public.public_catalog_versions;
begin
 perform pg_advisory_xact_lock(261201,1);
 if p_revision is null or p_revision !~ '^[0-9a-f]{64}$' or p_hashes is null
 or coalesce(cardinality(p_hashes),0) not between 1 and 64
 or exists(select 1 from unnest(p_hashes) h where h is null or h !~ '^[0-9a-f]{64}$')
 or p_input_count is null or p_input_count not between 1 and 50000 then raise exception 'INVALID_CATALOG'; end if;
 select * into v from public.public_catalog_versions where revision=p_revision;
 if found then
  if v.ready then return public.public_catalog_status(p_revision); end if;
  if v.expected_hashes is distinct from p_hashes or v.input_count<>p_input_count then raise exception 'CATALOG_MANIFEST_CONFLICT'; end if;
 else
  insert into public.public_catalog_versions(revision,expected_hashes,input_count) values(p_revision,p_hashes,p_input_count);
 end if;
 return public.public_catalog_status(p_revision);
end $$;
create function public.stage_public_catalog_part(p_revision text,p_part integer,p_payload text) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='8s' as $$
declare v public.public_catalog_versions; rows jsonb; n integer;
begin
 perform pg_advisory_xact_lock(261201,1);
 select * into v from public.public_catalog_versions where revision=p_revision;
 if not found then raise exception 'CATALOG_NOT_STARTED'; end if;
 if v.ready then return public.public_catalog_status(p_revision); end if;
 if p_part is null or p_part<0 or p_part>=cardinality(v.expected_hashes) or p_payload is null or octet_length(p_payload)>450000
 or encode(sha256(convert_to(p_payload,'UTF8')),'hex') is distinct from v.expected_hashes[p_part+1]
 then raise exception 'CATALOG_PART_INVALID'; end if;
 rows=p_payload::jsonb;
 if jsonb_typeof(rows) is distinct from 'array' then raise exception 'CATALOG_PART_INVALID'; end if;
 n=jsonb_array_length(rows);
 if n<1 or n>v.input_count then raise exception 'CATALOG_PART_INVALID'; end if;
 if exists(select 1 from jsonb_array_elements(rows) x where jsonb_typeof(x) is distinct from 'object'
 or x->>'subject_id' is null or x->>'subject_id' not in ('algorithm','os')
 or x->>'unit_id' is null or x->>'unit_id' !~ '^u([2-9]|[1-9][0-9]{1,2})$'
 or coalesce(length(x->>'source_key'),0) not between 1 and 200
 or jsonb_typeof(x->'content') is distinct from 'object'
 or coalesce(length(x->'content'->>'question'),0)=0
 or x->'content'->>'type' is null or x->'content'->>'type' not in ('choice','fill_blank','disputed','choice_options_missing','short_answer')
 or jsonb_typeof(x->'content'->'options') is distinct from 'array'
 or x->'content'->>'correct_answer' is null) then raise exception 'CATALOG_PART_INVALID'; end if;
 if v.receipts ? p_part::text then return jsonb_build_object('part',p_part,'replayed',true); end if;
 insert into public.public_catalog_entries(catalog_revision,subject_id,unit_id,source_key,signature,stem_key,structure_key)
 select distinct p_revision,subject_id,unit_id,source_key,public.contribution_key(content,'signature'),public.contribution_key(content,'stem'),public.contribution_key(content,'structure')
 from jsonb_to_recordset(rows) as x(subject_id text,unit_id text,source_key text,content jsonb)
 on conflict(catalog_revision,subject_id,source_key,signature) do nothing;
 update public.public_catalog_versions set receipts=receipts||jsonb_build_object(p_part::text,n) where revision=p_revision;
 return jsonb_build_object('part',p_part,'received',n);
end $$;
create function public.finish_public_catalog(p_revision text) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='8s' as $$
declare v public.public_catalog_versions; n integer;
begin
 perform pg_advisory_xact_lock(261201,1);
 select * into v from public.public_catalog_versions where revision=p_revision;
 if not found then raise exception 'CATALOG_NOT_STARTED'; end if;
 if v.ready then return public.public_catalog_status(p_revision); end if;
 if (select count(*) from jsonb_each(v.receipts))<>cardinality(v.expected_hashes)
 or (select sum(value::integer) from jsonb_each_text(v.receipts)) is distinct from v.input_count::bigint
 then raise exception 'CATALOG_PARTS_MISSING'; end if;
 select count(*) into n from public.public_catalog_entries where catalog_revision=p_revision;
 if n<1 or n>v.input_count then raise exception 'INVALID_CATALOG'; end if;
 update public.public_catalog_versions set ready=true,record_count=n,ready_at=now() where revision=p_revision;
 return public.public_catalog_status(p_revision);
end $$;
revoke all on function public.public_catalog_status(text),public.begin_public_catalog(text,text[],integer),public.stage_public_catalog_part(text,integer,text),public.finish_public_catalog(text) from public,anon,authenticated;
grant execute on function public.public_catalog_status(text),public.begin_public_catalog(text,text[],integer),public.stage_public_catalog_part(text,integer,text),public.finish_public_catalog(text) to service_role;

create or replace function public.submit_public_contribution(p_request_id uuid,p_subject text,p_unit text,p_questions jsonb,p_client_hash text,p_catalog_revision text) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='8s' as $$
declare c jsonb; bare jsonb; k text; sk text; tk text; options text[]; ans text[]; conflicting_stems text[];
 added integer:=0; duplicates integer:=0; review integer:=0; pruned integer:=0; ids jsonb:='[]'; v_result jsonb; hits integer; dest_count integer; hourly timestamptz:=date_trunc('hour',now());
begin
 -- One lock serializes quota, idempotency, cross-batch duplicates and retention.
 perform pg_advisory_xact_lock(261201,1);
 select b.result into v_result from public.public_contribution_batches b where b.request_id=p_request_id;
 if found then
  if not exists(select 1 from public.public_contribution_batches b where b.request_id=p_request_id and b.subject_id=p_subject and b.unit_id=p_unit and b.payload_key=encode(sha256(convert_to(p_questions::text,'UTF8')),'hex')) then raise exception 'INVALID_RETRY'; end if;
  return v_result || jsonb_build_object('replayed',true);
 end if;
 if p_request_id is null or p_subject is null or p_unit is null or p_client_hash is null or p_questions is null or p_subject not in ('algorithm','os') or p_unit !~ '^u([2-9]|[1-9][0-9]{1,2})$' or p_client_hash !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_questions) is distinct from 'array' then raise exception 'INVALID_CONTENT'; end if;
 if jsonb_array_length(p_questions) not between 1 and 100 or octet_length(p_questions::text)>600000 then raise exception 'INVALID_CONTENT'; end if;
 if p_catalog_revision is null or not exists(select 1 from public.public_catalog_versions where revision=p_catalog_revision and ready) then raise exception 'CATALOG_OUTDATED'; end if;
 -- Only existing built-in catalog units or published collaboration units are eligible.
 if not exists(select 1 from public.public_catalog_entries where catalog_revision=p_catalog_revision and subject_id=p_subject and unit_id=p_unit) and not exists(select 1 from public.published_questions where subject_id=p_subject and unit_id=p_unit and visible) then raise exception 'INVALID_UNIT'; end if;
 insert into public.public_contribution_limits values(hourly,p_client_hash,1) on conflict(bucket,client_hash) do update set hits=public.public_contribution_limits.hits+1 returning public.public_contribution_limits.hits into hits;
 if hits>20 or (select count(*) from public.public_contributed_questions where published_at>=date_trunc('day',now()))+jsonb_array_length(p_questions)>1000 then raise exception 'CONTRIBUTION_LIMIT'; end if;
 insert into public.public_contribution_batches(request_id,subject_id,unit_id,payload_key,result) values(p_request_id,p_subject,p_unit,encode(sha256(convert_to(p_questions::text,'UTF8')),'hex'),'{}');
 select array_agg(stem) into conflicting_stems from (select public.contribution_key(value,'stem') stem from jsonb_array_elements(p_questions) group by public.contribution_key(value,'stem') having count(distinct public.contribution_key(value,'signature'))>1) conflicts;
 for c in select value from jsonb_array_elements(p_questions) loop
  if jsonb_typeof(c) is distinct from 'object' then raise exception 'INVALID_CONTENT'; end if;
  bare=c-'source_type';
  if exists(select 1 from jsonb_object_keys(c) x where x not in ('question','type','options','correct_answer','source_type')) or not public.collaboration_valid_content(bare) or c->>'type' not in ('choice','fill_blank') then raise exception 'INVALID_CONTENT'; end if;
  if c->>'type'='choice' then
   if c->>'source_type' is null or c->>'source_type' not in ('單選','複選') or jsonb_array_length(c->'options')<2 then raise exception 'INVALID_CONTENT'; end if;
   select array_agg(public.contribution_text(regexp_replace(value,'^[[:space:]]*[A-L][.．、)）:][[:space:]]*',''))) into options from jsonb_array_elements_text(c->'options');
   select array_agg(public.contribution_text(regexp_replace(value,'^[[:space:]]*[A-L][.．、)）:][[:space:]]*',''))) into ans from regexp_split_to_table(c->>'correct_answer',E'\r?\n') value where btrim(value)<>'';
   if cardinality(options)<>(select count(distinct x) from unnest(options) x) or coalesce(cardinality(ans),0)=0 or not ans<@options or (c->>'source_type'='單選' and cardinality(ans)<>1) then raise exception 'INVALID_CONTENT'; end if;
  elsif c->>'source_type' is distinct from '填空' then raise exception 'INVALID_CONTENT'; end if;
  k=public.contribution_key(c,'signature');sk=public.contribution_key(c,'stem');tk=public.contribution_key(c,'structure');
  if sk=any(coalesce(conflicting_stems,array[]::text[])) then
   review=review+1;
  elsif exists(select 1 from public.public_catalog_entries where catalog_revision=p_catalog_revision and subject_id=p_subject and signature=k) or exists(select 1 from public.public_contributed_questions where subject_id=p_subject and signature=k) or exists(select 1 from public.published_questions where subject_id=p_subject and public.contribution_key(content,'signature')=k) or exists(select 1 from public.question_replacements where subject_id=p_subject and visible and public.contribution_key(content,'signature')=k) then
   duplicates=duplicates+1;
  elsif exists(select 1 from public.public_catalog_entries where catalog_revision=p_catalog_revision and subject_id=p_subject and stem_key=sk) or exists(select 1 from public.public_contributed_questions where subject_id=p_subject and stem_key=sk) or exists(select 1 from public.published_questions where subject_id=p_subject and public.contribution_key(content,'stem')=sk) or exists(select 1 from public.question_replacements where subject_id=p_subject and public.contribution_key(content,'stem')=sk) then
   review=review+1;
  else
   insert into public.public_contributed_questions(batch_id,source_request_id,subject_id,unit_id,content,signature,stem_key,structure_key) values(p_request_id,p_request_id,p_subject,p_unit,c,k,sk,tk) returning ids||jsonb_build_array(id) into ids;
   added=added+1;
  end if;
 end loop;
 -- Delete only history metadata. ON DELETE SET NULL retains all published questions.
 if (select count(*) from public.public_contribution_batches)>100 then
  delete from public.public_contribution_batches where request_id in(select request_id from public.public_contribution_batches order by created_at desc,request_id desc offset 50);
  get diagnostics pruned=row_count;
 end if;
 delete from public.public_contribution_limits where bucket<now()-interval '48 hours';
 v_result=jsonb_build_object('request_id',p_request_id,'added',added,'duplicates',duplicates,'review',review,'question_ids',ids,'history_pruned',pruned);
 update public.public_contribution_batches set result=v_result where request_id=p_request_id;
 return v_result;
end $$;
revoke all on function public.submit_public_contribution(uuid,text,text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.submit_public_contribution(uuid,text,text,jsonb,text,text) to service_role;
notify pgrst,'reload schema';
commit;

-- Read-only installation receipt. The deployed revision must be ready.
select revision,ready,record_count,input_count from public.public_catalog_versions order by created_at desc;
