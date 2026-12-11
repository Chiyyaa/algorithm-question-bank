-- Daily rewards use the database clock in Asia/Taipei. No existing ranks are reset.
begin;
create table public.exam_daily_rewards(
 user_id uuid not null references public.collaboration_members(user_id),match_id uuid not null references public.exam_matches(id),
 reward_day date not null,slot smallint not null check(slot between 1 and 3),eligible boolean not null default true,
 primary key(user_id,match_id)
);
create unique index exam_daily_three on public.exam_daily_rewards(user_id,reward_day,slot) where eligible;
create table public.exam_bounties(
 user_id uuid not null references public.collaboration_members(user_id),claim_day date not null,
 match_id uuid references public.exam_matches(id),question_index smallint check(question_index between 0 and 7),used_at timestamptz,
 primary key(user_id,claim_day),check((match_id is null and question_index is null and used_at is null) or (match_id is not null and question_index is not null and used_at is not null))
);
create unique index exam_one_bounty_per_match on public.exam_bounties(user_id,match_id) where match_id is not null;
alter table public.exam_daily_rewards enable row level security;
alter table public.exam_bounties enable row level security;
revoke all on public.exam_daily_rewards,public.exam_bounties from public,anon,authenticated,service_role;
update public.exam_seasons set name='檸檬水狂歡節' where active;

create function public.exam_daily_status(p_user uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare d date:=(clock_timestamp() at time zone 'Asia/Taipei')::date;c public.exam_bounties;n integer;
begin
 perform public.exam_member(p_user);
 select * into c from public.exam_bounties where user_id=p_user and claim_day=d;
 select count(*) into n from public.exam_daily_rewards where user_id=p_user and reward_day=d and eligible;
 return jsonb_build_object('day',d,'lemonEarned',n,'lemonLimit',3,'bountyClaimed',c.user_id is not null,'bountyAvailable',c.user_id is not null and c.match_id is null);
end $$;
create function public.exam_daily_claim(p_user uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(621211);perform public.exam_member(p_user);
 insert into public.exam_bounties(user_id,claim_day) values(p_user,(clock_timestamp() at time zone 'Asia/Taipei')::date) on conflict do nothing;
 return public.exam_daily_status(p_user);
end $$;
create function public.exam_daily_reward(p_user uuid,p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare d date:=(clock_timestamp() at time zone 'Asia/Taipei')::date;s integer;
begin
 if exists(select 1 from public.exam_daily_rewards where user_id=p_user and match_id=p_id) then return false;end if;
 select min(i) into s from generate_series(1,3) i where not exists(select 1 from public.exam_daily_rewards where user_id=p_user and reward_day=d and slot=i and eligible);
 if s is null then return false;end if;
 insert into public.exam_daily_rewards values(p_user,p_id,d,s,true);
 insert into public.exam_skill_grants(user_id,grant_key) values(p_user,'daily:'||p_id);
 return true;
end $$;
create function public.exam_bounty_use(p_user uuid,p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.exam_matches;c public.exam_bounties;i integer;j integer;d date;
begin
 perform pg_advisory_xact_lock(621211);d:=(clock_timestamp() at time zone 'Asia/Taipei')::date;perform public.exam_member(p_user);
 select * into g from public.exam_matches where id=p_id and (host_id=p_user or guest_id=p_user) for update;
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 if exists(select 1 from public.exam_bounties where user_id=p_user and match_id=p_id) then return public.exam_read(p_user,p_id);end if;
 i:=case when g.host_id=p_user then 0 else 1 end;
 if g.state->>'mode'<>'ranked' or g.state->>'status'<>'waiting' or (g.state#>>array['players',i::text,'ready'])::boolean or (g.state->>'expiresAt')::numeric<=extract(epoch from clock_timestamp())*1000 then raise exception 'EXAM_BOUNTY_WAITING';end if;
 select * into c from public.exam_bounties where user_id=p_user and claim_day=d and match_id is null for update;
 if not found then raise exception 'EXAM_BOUNTY_EMPTY';end if;
 j:=floor(random()*8)::integer;
 update public.exam_bounties set match_id=p_id,question_index=j,used_at=clock_timestamp() where user_id=p_user and claim_day=d;
 update public.exam_matches set state=jsonb_set(state,array['players',i::text,'bountyIndex'],to_jsonb(j)),revision=revision+1,updated_at=now() where id=p_id;
 return public.exam_read(p_user,p_id);
end $$;

create or replace function public.exam_award(p_user uuid,p_season text,p_subject text,p_kind text,p_outcome text,p_start_points integer,p_bonus integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.exam_ratings;before_points integer;t integer;after_t integer;delta integer;floors integer[]:=array[0,60,150,270,420];wins integer[]:=array[45,35,25,20,20];losses integer[]:=array[0,0,0,10,15];had_buff boolean;awarded boolean:=false;k text;new_reached integer[];i integer;
begin
 select * into strict r from public.exam_ratings where season=p_season and subject=p_subject and user_id=p_user for update;
 if p_bonus not in(0,50) or p_bonus is null then raise exception 'EXAM_INVALID';end if;
 before_points:=r.points;t:=public.exam_tier(p_start_points);had_buff:=r.buff;
 delta:=case p_outcome when 'win' then wins[t+1] when 'draw' then case when t=0 then 20 else 10 end else -losses[t+1] end;
 if r.buff and p_outcome='win' then delta:=delta*2;end if;
 if r.buff and p_outcome='loss' then delta:=0;end if;
 if p_outcome<>'draw' then r.buff:=false;end if;
 delta:=delta+p_bonus;
 r.points:=greatest(0,r.points+delta);
 if r.protection>0 and p_outcome<>'draw' then
  r.points:=greatest(r.points,floors[r.protected_tier+1]);r.protection:=r.protection-1;
 end if;
 after_t:=public.exam_tier(r.points);
 new_reached:=r.reached;
 if after_t>public.exam_tier(before_points) then
  r.protection:=2;r.protected_tier:=after_t;
  for i in (public.exam_tier(before_points)+1)..after_t loop
   if not(i=any(new_reached)) then new_reached:=array_append(new_reached,i);awarded:=true;end if;
  end loop;
  if awarded then r.buff:=true;end if;
 end if;
 k:=case p_outcome when 'win' then 'wins' when 'draw' then 'draws' else 'losses' end;
 r.stats:=jsonb_set(r.stats,array[p_kind,k],to_jsonb(coalesce((r.stats#>>array[p_kind,k])::integer,0)+1));
 update public.exam_ratings set points=r.points,buff=r.buff,protection=r.protection,protected_tier=r.protected_tier,reached=new_reached,stats=r.stats,updated_at=now() where season=p_season and subject=p_subject and user_id=p_user;
 return jsonb_build_object('bountyBonus',p_bonus,'before',before_points,'after',r.points,'delta',r.points-before_points,'outcome',p_outcome,'buffUsed',had_buff and p_outcome<>'draw','buff',r.buff,'newBuff',awarded,'protection',r.protection,'tier',after_t);
end $$;

create or replace function public.exam_award(p_user uuid,p_season text,p_subject text,p_kind text,p_outcome text,p_start_points integer) returns jsonb language sql security definer set search_path='' as $$select public.exam_award(p_user,p_season,p_subject,p_kind,p_outcome,p_start_points,0);$$;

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
 return jsonb_build_object('daily',public.exam_daily_status(p_user),'skills',public.exam_skills(p_user),'rating',to_jsonb(r),'season',(select to_jsonb(s) from public.exam_seasons s where id=r.season),'board',board,'own',own,'activeMatch',active_match,'history',history);
end $$;
create or replace function public.exam_read(p_user uuid,p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.exam_matches;
begin
 perform public.exam_member(p_user);
 select * into g from public.exam_matches where id=p_id and (host_id=p_user or guest_id=p_user);
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 return jsonb_build_object('skillPending',exists(select 1 from public.exam_skill_uses where match_id=p_id and actor_id=p_user and (received_at is null or ends_at>clock_timestamp())),'daily',public.exam_daily_status(p_user),'skills',public.exam_skills(p_user),'effect',public.exam_skill_effect(p_user,p_id),'state',g.state,'revision',g.revision,'serverNow',floor(extract(epoch from clock_timestamp())*1000));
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
 if p_state#>'{players,0,bountyIndex}' is distinct from g.state#>'{players,0,bountyIndex}' or p_state#>'{players,1,bountyIndex}' is distinct from g.state#>'{players,1,bountyIndex}' then raise exception 'EXAM_INVALID';end if;
 s:=p_state;
 if g.state->>'status'='waiting' and s->>'status'='playing' then
  for i in 0..1 loop
   uid:=(s#>>array['players',i::text,'userId'])::uuid;
   if uid is not null and s#>>array['players',i::text,'bountyIndex'] is not null and not exists(select 1 from public.exam_bounties where user_id=uid and match_id=p_id and claim_day=(clock_timestamp() at time zone 'Asia/Taipei')::date) then
    s:=jsonb_set(s,array['players',i::text],(s#>array['players',i::text])-'bountyIndex');
    update public.exam_bounties set match_id=null,question_index=null,used_at=null where user_id=uid and match_id=p_id;
   end if;
  end loop;
 end if;
 if s->>'status'='finished' and not g.settled then
  ranked:=s->>'mode'='ranked' and coalesce(s->>'reason','')<>'system_void';
  win:=case when s->>'winner' is null then null else (s->>'winner')::integer end;
  for i in 0..1 loop
   p:=s#>array['players',i::text];uid:=(p->>'userId')::uuid;
   if uid is not null then
    outcome:=case when win is null then 'draw' when win=i then 'win' else 'loss' end;
    if ranked then award:=public.exam_award(uid,g.season,g.subject,s->>'kind',outcome,(p->>'startPoints')::integer,case when coalesce((p->>'bountyCorrect')::boolean,false) and p->>'bountyIndex' is not null then 50 else 0 end);
    else award:=jsonb_build_object('delta',0,'outcome',case when s->>'reason'='system_void' then 'void' else outcome end);end if;
    if ranked and coalesce((p->>'draftScore')::integer,0)>=5 then award:=award||jsonb_build_object('dailyLemon',public.exam_daily_reward(uid,p_id));end if;
    s:=jsonb_set(s,array['players',i::text,'award'],award);
   end if;
  end loop;
 end if;
 update public.exam_matches set state=s,revision=revision+1,settled=(s->>'status'='finished'),updated_at=now() where id=p_id;
 if s->>'status' in('finished','cancelled') then delete from public.exam_busy where match_id=p_id;end if;
 if s->>'status'='cancelled' then update public.exam_bounties set match_id=null,question_index=null,used_at=null where match_id=p_id;end if;
 return public.exam_read(p_user,p_id);
end $$;
create or replace function public.exam_void(p_admin uuid,p_code text,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.exam_matches;h public.exam_matches;s jsonb;uid uuid;r public.exam_ratings;a jsonb;seat integer;win integer;outcome text;
begin
 perform pg_advisory_xact_lock(621211);
 if not exists(select 1 from public.collaboration_members where user_id=p_admin and active and role='admin') then raise exception 'EXAM_MEMBER_REQUIRED' using errcode='42501';end if;
 if p_reason is null or length(btrim(p_reason)) not between 1 and 300 then raise exception 'EXAM_INVALID';end if;
 select * into g from public.exam_matches where code=p_code for update;
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 if g.state->>'reason'='system_void' then return jsonb_build_object('ok',true);end if;
 if exists(select 1 from public.exam_busy where user_id in(g.host_id,g.guest_id) and match_id<>g.id) then raise exception 'EXAM_BUSY';end if;
 s:=g.state||jsonb_build_object('status','finished','reason','system_void','winner',null);
 update public.exam_matches set state=s,settled=true,revision=revision+1,updated_at=now() where id=g.id;
 delete from public.exam_busy where match_id=g.id;
 update public.exam_daily_rewards set eligible=false where match_id=g.id;
 update public.exam_skill_grants set eligible=false where grant_key='daily:'||g.id;
 update public.exam_bounties set match_id=null,question_index=null,used_at=null where match_id=g.id;
 -- Rebuild only affected subject/season ratings from immutable completed outcomes.
 -- This also restores consumed buffs and recalculates later tier rewards after a confirmed fault.
 foreach uid in array array[g.host_id,g.guest_id] loop
  if uid is null then continue;end if;
  update public.exam_ratings set points=0,reached=array[0],buff=false,protection=0,protected_tier=0,
   stats='{"human":{"wins":0,"losses":0,"draws":0},"cpu":{"wins":0,"losses":0,"draws":0}}',updated_at=now()
   where user_id=uid and season=g.season and subject=g.subject;
  for h in select * from public.exam_matches where (host_id=uid or guest_id=uid) and season=g.season and subject=g.subject
   and state->>'status'='finished' and state->>'mode'='ranked' and coalesce(state->>'reason','')<>'system_void' order by created_at,id loop
   select * into strict r from public.exam_ratings where user_id=uid and season=g.season and subject=g.subject;
   seat:=case when h.host_id=uid then 0 else 1 end;
   win:=case when h.state->>'winner' is null then null else (h.state->>'winner')::integer end;
   outcome:=case when win is null then 'draw' when win=seat then 'win' else 'loss' end;
   a:=public.exam_award(uid,g.season,g.subject,h.state->>'kind',outcome,r.points,case when coalesce((h.state#>>array['players',seat::text,'bountyCorrect'])::boolean,false) and h.state#>>array['players',seat::text,'bountyIndex'] is not null then 50 else 0 end);
   a:=a||jsonb_build_object('dailyLemon',exists(select 1 from public.exam_daily_rewards where user_id=uid and match_id=h.id and eligible));
   update public.exam_matches set state=jsonb_set(jsonb_set(state,array['players',seat::text,'award'],a),array['players',seat::text,'startPoints'],to_jsonb(r.points)),revision=revision+1 where id=h.id;
  end loop;
  select * into strict r from public.exam_ratings where user_id=uid and season=g.season and subject=g.subject;
  seat:=case when uid=g.host_id then 0 else 1 end;
  update public.exam_matches set state=jsonb_set(state,array['players',seat::text,'award'],jsonb_build_object('outcome','void','delta',0,'after',r.points,'tier',public.exam_tier(r.points))) where id=g.id;
 end loop;
 insert into public.site_security_audit(actor_id,action,detail) values(p_admin,'exam_match_voided',jsonb_build_object('match_id',g.id,'reason',btrim(p_reason)));
 return jsonb_build_object('ok',true);
end $$;

revoke all on function public.exam_daily_status(uuid),public.exam_daily_claim(uuid),public.exam_daily_reward(uuid,uuid),public.exam_bounty_use(uuid,uuid),public.exam_award(uuid,text,text,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.exam_daily_claim(uuid),public.exam_bounty_use(uuid,uuid) to service_role;
commit;
