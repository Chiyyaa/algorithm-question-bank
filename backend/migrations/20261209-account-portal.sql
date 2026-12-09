-- Additive migration for the existing project. No deletion, no Auth password changes.
begin;
alter table public.collaboration_members drop constraint collaboration_members_role_check;
alter table public.collaboration_members add constraint collaboration_members_role_check check(role in ('admin','contributor','user'));
alter table public.collaboration_members add column username text unique check(username ~ '^[a-z0-9][a-z0-9_.-]{2,31}$');
-- Existing members retain their identity, email and password; admin assigns usernames.
create or replace function public.collaboration_is_member() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.collaboration_members where user_id=auth.uid() and active and role in ('admin','contributor'));
$$;
create table public.site_account_requests (
 id uuid primary key,kind text not null check(kind in ('create','disable','reset')),
 username text not null check(username ~ '^[a-z0-9][a-z0-9_.-]{2,31}$'),
 display_name text not null check(length(display_name) between 1 and 80),
 contact text not null check(length(contact) between 1 and 200),
 reason text not null default '' check(length(reason)<=500),
 requested_role text not null check(requested_role in ('contributor','user')),
 applicant_id uuid references public.collaboration_members(user_id),
 status text not null default 'pending' check(status in ('pending','processing','completed','rejected','needs_check')),
 reviewer_id uuid references public.collaboration_members(user_id),
 review_note text not null default '' check(length(review_note)<=500),
 result_user_id uuid references public.collaboration_members(user_id),
 created_at timestamptz not null default now(),reviewed_at timestamptz
);
create function public.site_request_capacity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(612092);
 if (select count(*) from public.site_account_requests)>=3000 then raise exception 'REQUEST_CAPACITY'; end if;
 return new;
end $$;
create trigger site_request_capacity before insert on public.site_account_requests for each row execute function public.site_request_capacity();
revoke all on function public.site_request_capacity() from public,anon,authenticated;
create unique index site_request_pending on public.site_account_requests(kind,username) where status in ('pending','processing','needs_check');
create table public.site_visitors (
 visitor_key text primary key,ip inet not null,user_agent text not null check(length(user_agent)<=500),
 user_id uuid references public.collaboration_members(user_id),
 first_seen timestamptz not null default now(),last_seen timestamptz not null default now(),
 last_page_seen timestamptz,request_count bigint not null default 0,
 minute_bucket timestamptz not null default date_trunc('minute',now()),minute_count bigint not null default 0,
 peak_minute_count bigint not null default 0,last_path text not null default '' check(length(last_path)<=200)
);
create table public.site_blocks (
 id uuid primary key default gen_random_uuid(),kind text not null check(kind in ('ip','account')),
 ip inet,user_id uuid references public.collaboration_members(user_id),
 reason text not null check(length(reason) between 1 and 300),
 created_by uuid not null references public.collaboration_members(user_id),
 created_at timestamptz not null default now(),expires_at timestamptz,
 revoked_at timestamptz,revoked_by uuid references public.collaboration_members(user_id),
 check((kind='ip' and ip is not null and user_id is null) or (kind='account' and ip is null and user_id is not null))
);
create table public.site_security_audit (
 id bigint generated always as identity primary key,actor_id uuid references public.collaboration_members(user_id),
 action text not null,detail jsonb not null default '{}',created_at timestamptz not null default now()
);
alter table public.site_account_requests enable row level security;
alter table public.site_visitors enable row level security;
alter table public.site_blocks enable row level security;
alter table public.site_security_audit enable row level security;
revoke all on public.site_account_requests,public.site_visitors,public.site_blocks,public.site_security_audit from public,anon,authenticated;
grant select on public.site_account_requests,public.site_visitors,public.site_blocks,public.site_security_audit to authenticated;
create policy request_admin_read on public.site_account_requests for select to authenticated using(public.collaboration_is_admin());
create policy visitors_admin_read on public.site_visitors for select to authenticated using(public.collaboration_is_admin());
create policy blocks_admin_read on public.site_blocks for select to authenticated using(public.collaboration_is_admin());
create policy security_admin_read on public.site_security_audit for select to authenticated using(public.collaboration_is_admin());
grant all on public.site_account_requests,public.site_visitors,public.site_blocks,public.site_security_audit to service_role;
grant usage,select on sequence public.site_security_audit_id_seq to service_role;
grant select,insert,update on public.collaboration_members to service_role;
create function public.site_portal_status() returns jsonb language sql stable security definer set search_path='' as $$select jsonb_build_object('schema',1,'requestCount',(select count(*) from public.site_account_requests),'visitorCount',(select count(*) from public.site_visitors),'legacyReadsEnabled',(has_table_privilege('anon','public.published_questions','select') or has_column_privilege('anon','public.public_contributed_questions','content','select')));$$;
create function public.site_claim_request(p_id uuid,p_admin uuid,p_approve boolean,p_note text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.site_account_requests;
begin
 if not exists(select 1 from public.collaboration_members where user_id=p_admin and active and role='admin') then raise exception 'ADMIN_REQUIRED'; end if;
 select * into r from public.site_account_requests where id=p_id for update;
 if not found or r.status<>'pending' then raise exception 'REQUEST_NOT_PENDING'; end if;
 update public.site_account_requests set status=case when p_approve then 'processing' else 'rejected' end,reviewer_id=p_admin,review_note=left(coalesce(p_note,''),500),reviewed_at=now() where id=p_id returning * into r;
 insert into public.site_security_audit(actor_id,action,detail) values(p_admin,'request_review',jsonb_build_object('request_id',p_id,'approved',p_approve));
 return to_jsonb(r);
end $$;
create function public.site_record_visit(p_key text,p_ip inet,p_agent text,p_user uuid,p_count integer,p_path text,p_page boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare bucket timestamptz:=date_trunc('minute',now());
begin
 if p_count not between 1 and 1000000 or length(p_key)<>64 then raise exception 'INVALID_VISIT'; end if;
 -- Bounded storage: stop accepting new visitor identities at 5000; never auto-delete.
 perform pg_advisory_xact_lock(612091);
 if not exists(select 1 from public.site_visitors where visitor_key=p_key) and (select count(*) from public.site_visitors)>=5000 then return false; end if;
 insert into public.site_visitors(visitor_key,ip,user_agent,user_id,request_count,minute_bucket,minute_count,peak_minute_count,last_path,last_page_seen)
 values(p_key,p_ip,left(p_agent,500),p_user,p_count,bucket,p_count,p_count,left(p_path,200),case when p_page then now() end)
 on conflict(visitor_key) do update set last_seen=now(),user_id=coalesce(excluded.user_id,site_visitors.user_id),user_agent=excluded.user_agent,
 request_count=site_visitors.request_count+excluded.request_count,
 minute_bucket=bucket,minute_count=case when site_visitors.minute_bucket=bucket then site_visitors.minute_count+excluded.minute_count else excluded.minute_count end,
 peak_minute_count=greatest(site_visitors.peak_minute_count,case when site_visitors.minute_bucket=bucket then site_visitors.minute_count+excluded.minute_count else excluded.minute_count end),
 last_path=case when p_page then excluded.last_path else site_visitors.last_path end,
 last_page_seen=case when p_page then now() else site_visitors.last_page_seen end;
 return true;
end $$;
revoke all on function public.site_portal_status(),public.site_claim_request(uuid,uuid,boolean,text),public.site_record_visit(text,inet,text,uuid,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.site_portal_status(),public.site_claim_request(uuid,uuid,boolean,text),public.site_record_visit(text,inet,text,uuid,integer,text,boolean) to service_role;
-- Finalize only after the new Worker/UI is deployed, avoiding downtime for the old site.
create function public.site_lockdown_bank(p_admin uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.collaboration_members where user_id=p_admin and active and role='admin') then raise exception 'ADMIN_REQUIRED'; end if;
 revoke select on public.published_questions,public.public_contributed_questions,public.published_question_feed,public.question_replacements from anon,authenticated;
 -- Existing contribution setup granted SELECT per-column; revoke those too.
 revoke select(id,subject_id,unit_id,content,visible,published_at) on public.public_contributed_questions from anon,authenticated;
 revoke execute on function public.published_question_counts(),public.public_question_feed_counts() from public,anon,authenticated;
 insert into public.site_security_audit(actor_id,action,detail) values(p_admin,'bank_access_protected','{}');
end $$;
grant select on public.published_questions,public.public_contributed_questions,public.published_question_feed,public.question_replacements to service_role;
grant execute on function public.published_question_counts(),public.public_question_feed_counts() to service_role;
revoke all on function public.site_lockdown_bank(uuid) from public,anon,authenticated;
grant execute on function public.site_lockdown_bank(uuid) to service_role;
commit;
