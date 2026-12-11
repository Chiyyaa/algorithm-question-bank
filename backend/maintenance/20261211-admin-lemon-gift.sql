-- Explicitly authorized one-time gift. Exactly one enabled administrator is required.
begin;
do $$declare u uuid;n integer;begin
 select user_id into strict u from public.collaboration_members where role='admin' and active;
 insert into public.exam_skill_grants(user_id,grant_key) select u,'admin-gift:20261211-festival:'||i from generate_series(1,10) i on conflict do nothing;
 get diagnostics n=row_count;
 if n>0 then insert into public.site_security_audit(actor_id,action,detail) values(u,'lemon_admin_gift',jsonb_build_object('added',n,'gift','20261211-festival'));end if;
end $$;
commit;
