alter table public.scheduled_social_posts
  add column if not exists media_type text;

alter table public.scheduled_social_posts
  drop constraint if exists scheduled_social_posts_media_type_check;

alter table public.scheduled_social_posts
  add constraint scheduled_social_posts_media_type_check
  check (media_type is null or media_type in ('image','video'));

-- The worker deliberately does not automatically retry a provider request whose
-- outcome may be uncertain, to avoid duplicate public posts.
