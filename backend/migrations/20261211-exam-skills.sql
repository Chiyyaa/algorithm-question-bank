-- Additive skill ledger. No question, account, rating or match is deleted.
begin;
create table public.exam_skill_grants(
 user_id uuid not null references public.collaboration_members(user_id),grant_key text not null,
 season text references public.exam_seasons(id),subject text check(subject in('algorithm','os')),tier integer check(tier between 1 and 4),
 eligible boolean not null default true,credited boolean not null default true,created_at timestamptz not null default now(),primary key(user_id,grant_key)
);
create table public.exam_skill_uses(
 id uuid primary key,match_id uuid not null references public.exam_matches(id),
 actor_id uuid not null references public.collaboration_members(user_id),target_id uuid not null references public.collaboration_members(user_id),
 created_at timestamptz not null default now(),received_at timestamptz,ends_at timestamptz,
 check(actor_id<>target_id),check((received_at is null and ends_at is null) or (received_at is not null and ends_at>received_at))
);
create index exam_skill_actor on public.exam_skill_uses(actor_id);
create index exam_skill_inbox on public.exam_skill_uses(match_id,target_id,created_at desc);
alter table public.exam_skill_grants enable row level security;
alter table public.exam_skill_uses enable row level security;
revoke all on public.exam_skill_grants,public.exam_skill_uses from public,anon,authenticated,service_role;
-- Only protected procedures and triggers can mutate skills; no direct service-role writes.

create function public.exam_skill_promotions() returns trigger language plpgsql security definer set search_path='' as $$
declare t integer;
begin
 if tg_op='UPDATE' and new.reached is not distinct from old.reached then return new;end if;
 update public.exam_skill_grants set eligible=false where user_id=new.user_id and season=new.season and subject=new.subject;
 foreach t in array new.reached loop
  if t between 1 and 4 then
   insert into public.exam_skill_grants(user_id,grant_key,season,subject,tier)
    values(new.user_id,'promotion:'||new.season||':'||new.subject||':'||t,new.season,new.subject,t)
    on conflict(user_id,grant_key) do update set eligible=true;
  end if;
 end loop;
 return new;
end $$;
create trigger exam_skill_promotion_grants after insert or update of reached on public.exam_ratings for each row execute function public.exam_skill_promotions();
-- Existing players receive one starter. Prior tiers are marked without retroactive credit.
insert into public.exam_skill_grants(user_id,grant_key) select user_id,'starter' from public.collaboration_members;
insert into public.exam_skill_grants(user_id,grant_key,season,subject,tier,credited)
 select r.user_id,'promotion:'||r.season||':'||r.subject||':'||t,r.season,r.subject,t,false
 from public.exam_ratings r cross join lateral unnest(r.reached) t where t between 1 and 4;

create function public.exam_skills(p_user uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare earned integer;spent integer;
begin
 perform public.exam_member(p_user);
 insert into public.exam_skill_grants(user_id,grant_key) values(p_user,'starter') on conflict do nothing;
 select count(*) into earned from public.exam_skill_grants where user_id=p_user and eligible and credited;
 select count(*) into spent from public.exam_skill_uses u join public.exam_matches m on m.id=u.match_id where u.actor_id=p_user and coalesce(m.state->>'reason','')<>'system_void';
 return jsonb_build_object('lemon',greatest(0,earned-spent));
end $$;

create function public.exam_skill_effect(p_user uuid,p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u public.exam_skill_uses;g public.exam_matches;n timestamptz:=clock_timestamp();
begin
 perform pg_advisory_xact_lock(621211);n:=clock_timestamp();perform public.exam_member(p_user);
 select * into g from public.exam_matches where id=p_id and (host_id=p_user or guest_id=p_user);
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 if g.state->>'status'<>'playing' then return null;end if;
 select * into u from public.exam_skill_uses where match_id=p_id and target_id=p_user and (received_at is null or ends_at>n) order by created_at limit 1 for update;
 if not found then return null;end if;
 if u.received_at is null then
  update public.exam_skill_uses set received_at=n,ends_at=n+interval '15.734 seconds' where id=u.id returning * into u;
 end if;
 return jsonb_build_object('id',u.id,'type','lemon','startsAt',floor(extract(epoch from u.received_at)*1000),'endsAt',ceil(extract(epoch from u.ends_at)*1000));
end $$;

create or replace function public.exam_home(p_user uuid,p_subject text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.exam_ratings;board jsonb;own jsonb;active_match uuid;history jsonb;
begin
 r:=public.exam_rating(p_user,p_subject);
 with entries as (
  select a.user_id::text as id,m.display_name as name,a.points,false as computer
  from public.exam_ratings a join public.collaboration_members m on m.user_id=a.user_id and m.active
  where a.season=r.season and a.subject=p_subject
  union all select * from (values('bot-a','玩家A',90,true),('bot-b','玩家B',80,true),('bot-c','湯凱翔',70,true)) b
 ), ranked as(select *,row_number() over(order by points desc,id) as position from entries)
 select coalesce(jsonb_agg(to_jsonb(ranked) order by position) filter(where position<=10),'[]'),
  max(case when id=p_user::text then to_jsonb(ranked)::text end)::jsonb into board,own from ranked;
 select b.match_id into active_match from public.exam_busy b join public.exam_matches g on g.id=b.match_id where b.user_id=p_user and g.state->>'status' in('waiting','playing');
 select coalesce(jsonb_agg(h order by h->>'createdAt' desc),'[]') into history from (
  select jsonb_build_object('id',id,'subject',subject,'kind',state->>'kind','mode',state->>'mode','createdAt',created_at,'status',state->>'status','winner',state->'winner') h
  from public.exam_matches where (host_id=p_user or guest_id=p_user) and state->>'status' in('finished','cancelled') order by created_at desc limit 10
 ) recent;
 return jsonb_build_object('skills',public.exam_skills(p_user),'rating',to_jsonb(r),'season',(select to_jsonb(s) from public.exam_seasons s where id=r.season),'board',board,'own',own,'activeMatch',active_match,'history',history);
end $$;
create or replace function public.exam_read(p_user uuid,p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.exam_matches;
begin
 perform public.exam_member(p_user);
 select * into g from public.exam_matches where id=p_id and (host_id=p_user or guest_id=p_user);
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 return jsonb_build_object('skillPending',exists(select 1 from public.exam_skill_uses where match_id=p_id and actor_id=p_user and (received_at is null or ends_at>clock_timestamp())),'skills',public.exam_skills(p_user),'effect',public.exam_skill_effect(p_user,p_id),'state',g.state,'revision',g.revision,'serverNow',floor(extract(epoch from clock_timestamp())*1000));
end $$;
create or replace function public.exam_commit(p_user uuid,p_id uuid,p_revision integer,p_state jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.exam_matches;s jsonb;p jsonb;uid uuid;i integer;win integer;outcome text;award jsonb;ranked boolean;
begin
 perform pg_advisory_xact_lock(621211);perform public.exam_member(p_user);
 select * into g from public.exam_matches where id=p_id and (host_id=p_user or guest_id=p_user) for update;
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 if g.revision<>p_revision then raise exception 'EXAM_CONFLICT' using errcode='40001';end if;
 if g.state->>'status' in('finished','cancelled') then return public.exam_read(p_user,p_id);end if;
 if p_state->'questions' is distinct from g.state->'questions' or p_state->'subject' is distinct from g.state->'subject' or p_state->'kind' is distinct from g.state->'kind' or p_state->'mode' is distinct from g.state->'mode' or p_state->'season' is distinct from g.state->'season'
 or p_state#>'{players,0,userId}' is distinct from g.state#>'{players,0,userId}' or p_state#>'{players,1,userId}' is distinct from g.state#>'{players,1,userId}' then raise exception 'EXAM_INVALID';end if;
 if exists(select 1 from public.exam_skill_uses where match_id=p_id and target_id=p_user and (received_at is null or ends_at>clock_timestamp())) then
  i:=case when g.host_id=p_user then 0 else 1 end;
  if p_state#>array['players',i::text,'responses'] is distinct from g.state#>array['players',i::text,'responses']
   or (p_state#>>array['players',i::text,'submitted'])::boolean and not (g.state#>>array['players',i::text,'submitted'])::boolean and not coalesce((p_state#>>array['players',i::text,'forfeit'])::boolean,false) and (g.state->>'deadline')::numeric>extract(epoch from clock_timestamp())*1000 then raise exception 'EXAM_SKILL_ACTIVE';end if;
 end if;
 s:=p_state;
 if s->>'status'='finished' and not g.settled then
  ranked:=s->>'mode'='ranked' and coalesce(s->>'reason','')<>'system_void';
  win:=case when s->>'winner' is null then null else (s->>'winner')::integer end;
  for i in 0..1 loop
   p:=s#>array['players',i::text];uid:=(p->>'userId')::uuid;
   if uid is not null then
    outcome:=case when win is null then 'draw' when win=i then 'win' else 'loss' end;
    if ranked then award:=public.exam_award(uid,g.season,g.subject,s->>'kind',outcome,(p->>'startPoints')::integer);
    else award:=jsonb_build_object('delta',0,'outcome',case when s->>'reason'='system_void' then 'void' else outcome end);end if;
    s:=jsonb_set(s,array['players',i::text,'award'],award);
   end if;
  end loop;
 end if;
 update public.exam_matches set state=s,revision=revision+1,settled=(s->>'status'='finished'),updated_at=now() where id=p_id;
 if s->>'status' in('finished','cancelled') then delete from public.exam_busy where match_id=p_id;end if;
 return public.exam_read(p_user,p_id);
end $$;

create function public.exam_skill_cast(p_user uuid,p_id uuid,p_cast uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.exam_matches;u public.exam_skill_uses;seat integer;target uuid;n timestamptz:=clock_timestamp();
begin
 perform pg_advisory_xact_lock(621211);n:=clock_timestamp();perform public.exam_member(p_user);
 select * into u from public.exam_skill_uses where id=p_cast;
 if found then
  if u.actor_id<>p_user or u.match_id<>p_id then raise exception 'EXAM_NOT_FOUND';end if;
  return public.exam_read(p_user,p_id);
 end if;
 select * into g from public.exam_matches where id=p_id and (host_id=p_user or guest_id=p_user) for update;
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 if g.state->>'kind'<>'human' or g.state->>'status'<>'playing' or g.guest_id is null then raise exception 'EXAM_SKILL_HUMAN';end if;
 if (g.state->>'deadline')::numeric-extract(epoch from n)*1000<=60000 then raise exception 'EXAM_SKILL_LATE';end if;
 seat:=case when g.host_id=p_user then 0 else 1 end;target:=case when seat=0 then g.guest_id else g.host_id end;
 if (g.state#>>'{players,0,submitted}')::boolean or (g.state#>>'{players,1,submitted}')::boolean
  or (g.state#>>'{players,0,lastSeen}')::numeric<extract(epoch from n)*1000-60000
  or (g.state#>>'{players,1,lastSeen}')::numeric<extract(epoch from n)*1000-60000 then raise exception 'EXAM_SKILL_HUMAN';end if;
 if exists(select 1 from public.exam_skill_uses where match_id=p_id and target_id in(p_user,target) and (received_at is null or ends_at>n)) then raise exception 'EXAM_SKILL_ACTIVE';end if;
 if (public.exam_skills(p_user)->>'lemon')::integer<1 then raise exception 'EXAM_SKILL_EMPTY';end if;
 insert into public.exam_skill_uses(id,match_id,actor_id,target_id) values(p_cast,p_id,p_user,target);
 return public.exam_read(p_user,p_id);
end $$;
revoke all on function public.exam_skill_promotions(),public.exam_skills(uuid),public.exam_skill_effect(uuid,uuid),public.exam_skill_cast(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.exam_skill_cast(uuid,uuid,uuid) to service_role;
commit;
