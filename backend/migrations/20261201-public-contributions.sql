-- Additive migration. Run AFTER the existing collaboration/replacement migrations.
-- No anonymous table writes; the Worker alone invokes the service-role RPC.
begin;
do $$ begin
 if to_regclass('public.public_contributed_questions') is not null then raise exception '投稿資料表已存在，請先核對版本，勿重跑初始化。'; end if;
 if to_regclass('public.published_questions') is null or to_regclass('public.question_replacements') is null then raise exception '現有協作資料庫尚未完整安裝，請先停止並核對。'; end if;
end $$;
create or replace function public.contribution_text(v text) returns text
language plpgsql immutable set search_path='' as $$
declare m text[];
begin
 v=coalesce(v,'');
 for m in select regexp_matches(v,'[⁰¹²³⁴⁵⁶⁷⁸⁹]+','g') loop v=replace(v,m[1],'^'||translate(m[1],'⁰¹²³⁴⁵⁶⁷⁸⁹','0123456789')); end loop;
 for m in select regexp_matches(v,'[₀₁₂₃₄₅₆₇₈₉]+','g') loop v=replace(v,m[1],'_'||translate(m[1],'₀₁₂₃₄₅₆₇₈₉','0123456789')); end loop;
 return regexp_replace(normalize(v,NFKC),'[[:space:]]','','g');
end $$;
create or replace function public.contribution_stem(c jsonb) returns text
language plpgsql immutable set search_path='' as $$
declare v text:=c->>'question'; m text[]; ordinal integer:=0;
begin
 if c->>'type'='fill_blank' then
  v=regexp_replace(v,'\[\*\*([0-9]+)\*\*\]','[__\1__]','g');
  for m in select regexp_matches(v,'\[__([0-9]+)__\]','g') loop ordinal=greatest(ordinal,m[1]::integer); end loop;
  -- Unlabelled underscores occur in older supplied OS banks.
  ordinal=0;
  while v ~ '(^|[^A-Za-z0-9_])_{3,}' loop
   ordinal=ordinal+1;v=regexp_replace(v,'(^|[^A-Za-z0-9_])_{3,}','\1[__'||ordinal||'__]');
  end loop;
 end if;
 return public.contribution_text(v);
end $$;
create or replace function public.contribution_key(c jsonb, kind text) returns text
language plpgsql immutable set search_path='' as $$
declare options jsonb; answers jsonb; raw text; stem text;
begin
 stem=public.contribution_stem(c);
 if kind='stem' then return encode(sha256(convert_to(stem,'UTF8')),'hex'); end if;
 select coalesce(jsonb_agg(x order by x),'[]') into options from (
  select public.contribution_text(regexp_replace(value,'^[[:space:]]*[A-L][.．、)）:][[:space:]]*','')) x from jsonb_array_elements_text(coalesce(c->'options','[]'))
 ) t;
 if kind='structure' then return encode(sha256(convert_to(jsonb_build_array(stem,c->>'type',options)::text,'UTF8')),'hex'); end if;
 if c->>'type'='fill_blank' then answers=jsonb_build_array(public.contribution_text(c->>'correct_answer'));
 else
  select coalesce(jsonb_agg(x order by x),'[]') into answers from (
   select distinct public.contribution_text(regexp_replace(regexp_replace(value,'^[[:space:]]*[-*•][[:space:]]*',''),'^[[:space:]]*[A-L][.．、)）:][[:space:]]*','')) x
   from regexp_split_to_table(c->>'correct_answer',E'\r?\n') value where btrim(value)<>''
  ) t;
 end if;
 return encode(sha256(convert_to(jsonb_build_array(stem,c->>'type',options,answers)::text,'UTF8')),'hex');
end $$;
create index if not exists published_contribution_signature on public.published_questions(subject_id,public.contribution_key(content,'signature'));
create index if not exists published_contribution_stem on public.published_questions(subject_id,public.contribution_key(content,'stem'));
create index if not exists replacement_contribution_signature on public.question_replacements(subject_id,public.contribution_key(content,'signature'));
create index if not exists replacement_contribution_stem on public.question_replacements(subject_id,public.contribution_key(content,'stem'));
create table public.public_contribution_catalog_state(singleton boolean primary key default true check(singleton),revision text not null);
alter table public.public_contribution_catalog_state enable row level security;
revoke all on public.public_contribution_catalog_state from public,anon,authenticated;
grant all on public.public_contribution_catalog_state to service_role;
create table public.public_contribution_catalog (
 subject_id text not null,unit_id text not null,source_key text not null,
 signature text not null,stem_key text not null,structure_key text not null,
 primary key(subject_id,source_key,signature)
);
create index public_contribution_catalog_signature on public.public_contribution_catalog(subject_id,signature);
create index public_contribution_catalog_stem on public.public_contribution_catalog(subject_id,stem_key);
create table public.public_contribution_batches (
 request_id uuid primary key,subject_id text not null,unit_id text not null,
 created_at timestamptz not null default clock_timestamp(),payload_key text not null,result jsonb not null
);
create table public.public_contribution_limits (
 bucket timestamptz not null,client_hash text not null,hits integer not null,
 primary key(bucket,client_hash)
);
create table public.public_contributed_questions (
 id bigint primary key default nextval('public.published_questions_id_seq'::regclass),
 batch_id uuid references public.public_contribution_batches(request_id) on delete set null,
 source_request_id uuid not null,
 subject_id text not null check(subject_id in ('algorithm','os')),
 unit_id text not null check(unit_id ~ '^u([2-9]|[1-9][0-9]{1,2})$'),
 content jsonb not null,signature text not null,stem_key text not null,structure_key text not null,
 visible boolean not null default true,published_at timestamptz not null default now(),
 unique(subject_id,signature)
);
create index public_contributed_questions_unit on public.public_contributed_questions(subject_id,unit_id,id) where visible;
create index public_contributed_questions_stem on public.public_contributed_questions(subject_id,stem_key);
alter table public.public_contribution_catalog enable row level security;
alter table public.public_contribution_batches enable row level security;
alter table public.public_contribution_limits enable row level security;
alter table public.public_contributed_questions enable row level security;
revoke all on public.public_contribution_catalog,public.public_contribution_batches,public.public_contribution_limits,public.public_contributed_questions from public,anon,authenticated;
grant all on public.public_contribution_catalog,public.public_contribution_batches,public.public_contribution_limits,public.public_contributed_questions to service_role;
grant select(id,subject_id,unit_id,content,visible,published_at) on public.public_contributed_questions to anon,authenticated;
create policy contributed_read on public.public_contributed_questions for select to anon,authenticated using(visible);
grant select on public.public_contribution_batches to authenticated;
create policy contribution_history_admin on public.public_contribution_batches for select to authenticated using(public.collaboration_is_admin());
create view public.published_question_feed with (security_invoker=true) as
 select id,subject_id,unit_id,content,visible,published_at,false as public_source from public.published_questions
 union all select id,subject_id,unit_id,content,visible,published_at,true as public_source from public.public_contributed_questions;
grant select on public.published_question_feed to anon,authenticated,service_role;
create function public.public_question_feed_counts() returns table(subject_id text,unit_id text,question_count bigint)
language sql stable security definer set search_path='' as $$
 select q.subject_id,q.unit_id,count(*) from public.published_question_feed q where q.visible and q.unit_id<>'treasure' group by q.subject_id,q.unit_id
$$;
revoke all on function public.public_question_feed_counts() from public;
grant execute on function public.public_question_feed_counts() to anon,authenticated,service_role;
create function public.submit_public_contribution(p_request_id uuid,p_subject text,p_unit text,p_questions jsonb,p_client_hash text,p_catalog_revision text) returns jsonb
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
 if p_catalog_revision is null or not exists(select 1 from public.public_contribution_catalog_state where revision=p_catalog_revision) then raise exception 'CATALOG_OUTDATED'; end if;
 -- Only existing built-in catalog units or published collaboration units are eligible.
 if not exists(select 1 from public.public_contribution_catalog where subject_id=p_subject and unit_id=p_unit) and not exists(select 1 from public.published_questions where subject_id=p_subject and unit_id=p_unit and visible) then raise exception 'INVALID_UNIT'; end if;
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
  elsif exists(select 1 from public.public_contribution_catalog where subject_id=p_subject and signature=k) or exists(select 1 from public.public_contributed_questions where subject_id=p_subject and signature=k) or exists(select 1 from public.published_questions where subject_id=p_subject and public.contribution_key(content,'signature')=k) or exists(select 1 from public.question_replacements where subject_id=p_subject and visible and public.contribution_key(content,'signature')=k) then
   duplicates=duplicates+1;
  elsif exists(select 1 from public.public_contribution_catalog where subject_id=p_subject and stem_key=sk) or exists(select 1 from public.public_contributed_questions where subject_id=p_subject and stem_key=sk) or exists(select 1 from public.published_questions where subject_id=p_subject and public.contribution_key(content,'stem')=sk) or exists(select 1 from public.question_replacements where subject_id=p_subject and public.contribution_key(content,'stem')=sk) then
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
revoke all on function public.contribution_text(text),public.contribution_stem(jsonb),public.contribution_key(jsonb,text) from public;
grant execute on function public.contribution_text(text),public.contribution_stem(jsonb),public.contribution_key(jsonb,text) to service_role;
notify pgrst,'reload schema';
commit;
