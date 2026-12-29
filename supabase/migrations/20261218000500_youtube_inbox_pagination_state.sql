-- Persist YouTube comment pagination across manual checks so large inboxes are not truncated.
alter table public.social_inbox_cursors
 add column if not exists scan_page_token text,
 add column if not exists scan_new_comments integer not null default 0,
 add column if not exists scan_newest_at timestamptz,
 add column if not exists scan_baseline boolean not null default false;

alter table public.social_inbox_cursors
 add constraint social_inbox_cursors_scan_new_comments_nonnegative
 check (scan_new_comments >= 0);
