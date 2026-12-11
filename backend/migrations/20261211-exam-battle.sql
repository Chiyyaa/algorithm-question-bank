-- New ranked exam battles. Existing duel tables and question banks remain unchanged.
begin;
create table public.exam_seasons(id text primary key,name text not null,active boolean not null default false);
create unique index exam_one_active_season on public.exam_seasons(active) where active;
insert into public.exam_seasons values('trial-20261211','考科對戰・試行季',true);
create table public.exam_ratings(
 season text references public.exam_seasons(id),subject text check(subject in('algorithm','os')),
 user_id uuid references public.collaboration_members(user_id),points integer not null default 0 check(points>=0),
 reached integer[] not null default array[0],buff boolean not null default false,
 protection integer not null default 0 check(protection between 0 and 2),protected_tier integer not null default 0,
 stats jsonb not null default '{"human":{"wins":0,"losses":0,"draws":0},"cpu":{"wins":0,"losses":0,"draws":0}}',
 updated_at timestamptz not null default now(),primary key(season,subject,user_id)
);
create table public.exam_matches(
 id uuid primary key,code text not null unique check(code~'^[A-F0-9]{8}$'),
 host_id uuid not null references public.collaboration_members(user_id),guest_id uuid references public.collaboration_members(user_id),
 season text not null references public.exam_seasons(id),subject text not null check(subject in('algorithm','os')),
 state jsonb not null,revision integer not null default 1,settled boolean not null default false,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index exam_host_history on public.exam_matches(host_id,created_at desc);
create index exam_guest_history on public.exam_matches(guest_id,created_at desc);
create table public.exam_busy(user_id uuid primary key references public.collaboration_members(user_id),match_id uuid not null references public.exam_matches(id));
alter table public.exam_seasons enable row level security;
alter table public.exam_ratings enable row level security;
alter table public.exam_matches enable row level security;
alter table public.exam_busy enable row level security;
revoke all on public.exam_seasons,public.exam_ratings,public.exam_matches,public.exam_busy from public,anon,authenticated,service_role;
grant select on public.exam_seasons,public.exam_ratings,public.exam_matches,public.exam_busy to service_role;

create function public.exam_tier(p integer) returns integer language sql immutable set search_path='' as $$
 select case when p>=420 then 4 when p>=270 then 3 when p>=150 then 2 when p>=60 then 1 else 0 end;
$$;
create function public.exam_member(p_user uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.collaboration_members where user_id=p_user and active) then raise exception 'EXAM_MEMBER_REQUIRED' using errcode='42501';end if;
end $$;
create function public.exam_rating(p_user uuid,p_subject text) returns public.exam_ratings
language plpgsql security definer set search_path='' as $$
declare s text;r public.exam_ratings;
begin
 perform public.exam_member(p_user);
 select id into strict s from public.exam_seasons where active;
 if p_subject not in('algorithm','os') then raise exception 'EXAM_INVALID_SUBJECT';end if;
 insert into public.exam_ratings(season,subject,user_id) values(s,p_subject,p_user) on conflict do nothing;
 select * into r from public.exam_ratings where season=s and subject=p_subject and user_id=p_user;
 return r;
end $$;
create function public.exam_home(p_user uuid,p_subject text) returns jsonb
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
 return jsonb_build_object('rating',to_jsonb(r),'season',(select to_jsonb(s) from public.exam_seasons s where id=r.season),'board',board,'own',own,'activeMatch',active_match,'history',history);
end $$;
create function public.exam_read(p_user uuid,p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.exam_matches;
begin
 perform public.exam_member(p_user);
 select * into g from public.exam_matches where id=p_id and (host_id=p_user or guest_id=p_user);
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 return jsonb_build_object('state',g.state,'revision',g.revision,'serverNow',floor(extract(epoch from clock_timestamp())*1000));
end $$;
create function public.exam_create(p_user uuid,p_id uuid,p_state jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.exam_ratings;g public.exam_matches;code text;s jsonb;
begin
 perform pg_advisory_xact_lock(621211);
 perform public.exam_member(p_user);
 select * into g from public.exam_matches where id=p_id;
 if found then return public.exam_read(p_user,p_id);end if;
 delete from public.exam_busy b using public.exam_matches m where b.user_id=p_user and b.match_id=m.id and m.state->>'status' in('finished','cancelled');
 if exists(select 1 from public.exam_busy where user_id=p_user) then raise exception 'EXAM_BUSY';end if;
 if jsonb_array_length(p_state->'questions')<>8 or p_state->>'kind' not in('cpu','human') or p_state->>'mode' not in('ranked','practice','friendly') then raise exception 'EXAM_INVALID';end if;
 r:=public.exam_rating(p_user,p_state->>'subject');
 code:=upper(substr(replace(p_id::text,'-',''),1,8));
 s:=p_state||jsonb_build_object('id',p_id,'code',code,'season',r.season,'status','waiting','createdAt',floor(extract(epoch from clock_timestamp())*1000),'expiresAt',floor(extract(epoch from clock_timestamp())*1000)+300000);
 s:=jsonb_set(s,'{players,0}',(s#>'{players,0}')||jsonb_build_object('userId',p_user,'name',(select display_name from public.collaboration_members where user_id=p_user),'startPoints',r.points));
 insert into public.exam_matches(id,code,host_id,season,subject,state) values(p_id,code,p_user,r.season,r.subject,s);
 insert into public.exam_busy values(p_user,p_id);
 return public.exam_read(p_user,p_id);
end $$;
create function public.exam_join(p_user uuid,p_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.exam_matches;r public.exam_ratings;s jsonb;p jsonb;
begin
 perform pg_advisory_xact_lock(621211);perform public.exam_member(p_user);
 select * into g from public.exam_matches where code=p_code for update;
 if not found then raise exception 'EXAM_NOT_FOUND';end if;
 if g.host_id=p_user or g.guest_id=p_user then return public.exam_read(p_user,g.id);end if;
 if g.state->>'kind'<>'human' or g.state->>'status'<>'waiting' or (g.state->>'expiresAt')::numeric<extract(epoch from clock_timestamp())*1000 then raise exception 'EXAM_CLOSED';end if;
 if g.guest_id is not null then raise exception 'EXAM_FULL';end if;
 delete from public.exam_busy b using public.exam_matches m where b.user_id=p_user and b.match_id=m.id and m.state->>'status' in('finished','cancelled');
 if exists(select 1 from public.exam_busy where user_id=p_user) then raise exception 'EXAM_BUSY';end if;
 r:=public.exam_rating(p_user,g.subject);
 p:=jsonb_build_object('userId',p_user,'name',(select display_name from public.collaboration_members where user_id=p_user),'startPoints',r.points,'ready',false,'submitted',false,'forfeit',false,'responses','[]'::jsonb,'draftScore',0,'lastSeen',floor(extract(epoch from clock_timestamp())*1000));
 s:=jsonb_set(g.state,'{players,1}',p);
 update public.exam_matches set guest_id=p_user,state=s,revision=revision+1,updated_at=now() where id=g.id;
 insert into public.exam_busy values(p_user,g.id);
 return public.exam_read(p_user,g.id);
end $$;

create function public.exam_award(p_user uuid,p_season text,p_subject text,p_kind text,p_outcome text,p_start_points integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.exam_ratings;before_points integer;t integer;after_t integer;delta integer;floors integer[]:=array[0,60,150,270,420];wins integer[]:=array[45,35,25,20,20];losses integer[]:=array[0,0,0,10,15];had_buff boolean;awarded boolean:=false;k text;new_reached integer[];i integer;
begin
 select * into strict r from public.exam_ratings where season=p_season and subject=p_subject and user_id=p_user for update;
 before_points:=r.points;t:=public.exam_tier(p_start_points);had_buff:=r.buff;
 delta:=case p_outcome when 'win' then wins[t+1] when 'draw' then case when t=0 then 20 else 10 end else -losses[t+1] end;
 if r.buff and p_outcome='win' then delta:=delta*2;end if;
 if r.buff and p_outcome='loss' then delta:=0;end if;
 if p_outcome<>'draw' then r.buff:=false;end if;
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
 return jsonb_build_object('before',before_points,'after',r.points,'delta',r.points-before_points,'outcome',p_outcome,'buffUsed',had_buff and p_outcome<>'draw','buff',r.buff,'newBuff',awarded,'protection',r.protection,'tier',after_t);
end $$;
create function public.exam_commit(p_user uuid,p_id uuid,p_revision integer,p_state jsonb) returns jsonb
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
create function public.exam_void(p_admin uuid,p_code text,p_reason text) returns jsonb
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
   a:=public.exam_award(uid,g.season,g.subject,h.state->>'kind',outcome,r.points);
   update public.exam_matches set state=jsonb_set(jsonb_set(state,array['players',seat::text,'award'],a),array['players',seat::text,'startPoints'],to_jsonb(r.points)),revision=revision+1 where id=h.id;
  end loop;
  select * into strict r from public.exam_ratings where user_id=uid and season=g.season and subject=g.subject;
  seat:=case when uid=g.host_id then 0 else 1 end;
  update public.exam_matches set state=jsonb_set(state,array['players',seat::text,'award'],jsonb_build_object('outcome','void','delta',0,'after',r.points,'tier',public.exam_tier(r.points))) where id=g.id;
 end loop;
 insert into public.site_security_audit(actor_id,action,detail) values(p_admin,'exam_match_voided',jsonb_build_object('match_id',g.id,'reason',btrim(p_reason)));
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.exam_tier(integer),public.exam_member(uuid),public.exam_rating(uuid,text),public.exam_home(uuid,text),public.exam_read(uuid,uuid),public.exam_create(uuid,uuid,jsonb),public.exam_join(uuid,text),public.exam_award(uuid,text,text,text,text,integer),public.exam_commit(uuid,uuid,integer,jsonb),public.exam_void(uuid,text,text) from public,anon,authenticated,service_role;
-- Award and membership helpers are only called inside the protected procedures.
grant execute on function public.exam_home(uuid,text),public.exam_read(uuid,uuid),public.exam_create(uuid,uuid,jsonb),public.exam_join(uuid,text),public.exam_commit(uuid,uuid,integer,jsonb),public.exam_void(uuid,text,text) to service_role;
commit;
