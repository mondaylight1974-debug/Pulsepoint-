-- Ensure one approved action can create only one scheduled delivery record.
create unique index if not exists scheduled_social_posts_approval_id_uidx
  on public.scheduled_social_posts(approval_id);

-- Media is always supplied as a public HTTPS URL; never accept insecure schemes.
alter table public.scheduled_social_posts
  drop constraint if exists scheduled_social_posts_media_url_https_check;
alter table public.scheduled_social_posts
  add constraint scheduled_social_posts_media_url_https_check
  check (media_url is null or media_url ~* '^https://');
