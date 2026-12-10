-- Incremental only. Preserve all existing requests and question content.
begin;
alter table public.site_account_requests drop constraint site_account_requests_contact_check;
alter table public.site_account_requests alter column contact set default '';
alter table public.site_account_requests add constraint site_account_requests_contact_check check(length(contact)<=200);
-- Removed account authors may be detached while preserving submission IDs and publications.
alter table public.question_submissions alter column author_id drop not null;
-- The retired draft/unit editors must not accept writes from newly introduced user accounts,
-- or let anyone claim an authorless historical draft. Current publication uses the Worker.
revoke execute on function public.save_question_submission(uuid,text,text,jsonb,boolean,integer),public.create_collaboration_unit(text,text) from authenticated;
commit;
