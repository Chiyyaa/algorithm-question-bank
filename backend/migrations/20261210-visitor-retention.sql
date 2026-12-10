-- Incremental migration: expire only visitor groups whose last connection is over one hour old.
begin;
create index if not exists site_visitors_last_seen_idx on public.site_visitors(last_seen);
create or replace function public.site_prune_visitors() returns jsonb
language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz:=now()-interval '1 hour'; removed integer;
begin
 perform pg_advisory_xact_lock(612091);
 delete from public.site_visitors where last_seen<cutoff;
 get diagnostics removed=row_count;
 return jsonb_build_object('cutoff',cutoff,'deleted',removed);
end $$;
revoke all on function public.site_prune_visitors() from public,anon,authenticated;
grant execute on function public.site_prune_visitors() to service_role;
create or replace function public.site_record_visit(p_key text,p_ip inet,p_agent text,p_user uuid,p_count integer,p_path text,p_page boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare bucket timestamptz:=date_trunc('minute',now());
begin
 if p_count not between 1 and 1000000 or length(p_key)<>64 then raise exception 'INVALID_VISIT'; end if;
 -- Prune expired visitor groups under the same lock before enforcing capacity.
 perform public.site_prune_visitors();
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
-- Initial cleanup is part of this explicitly approved migration, not deployment builds.
select public.site_prune_visitors() as visitor_cleanup;
commit;
