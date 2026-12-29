# Scheduled social delivery

This feature is part of the Mr Light X Cloudflare Pages Functions API.

## What it does
- Reads only due rows from `scheduled_social_posts` with status `queued`.
- Claims each row with a conditional database update before calling a provider.
- Routes only to the existing Facebook, Threads, YouTube and TikTok Windsor.ai integrations.
- Stores each platform's provider result separately and updates the related approval record.
- Uses one delivery attempt per claimed post. It does not automatically retry an uncertain provider call, because a retry could publish a duplicate.

## Required Cloudflare Pages secrets
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `WINDSOR_API_KEY`
- `CRON_SECRET` — a long, random secret used only by the scheduler when calling this endpoint.

Optional account overrides:
- `WINDSOR_FACEBOOK_ACCOUNT_ID`
- `WINDSOR_YOUTUBE_ACCOUNT_ID`
- `WINDSOR_TIKTOK_ACCOUNT_ID`
- `WINDSOR_THREADS_ACCOUNT_ID`

The current default account IDs are inherited from the existing Mr Light X publishing integration. Do not put credentials or secret values in GitHub.

## Trigger
Call `POST /api/cron/social-delivery` with header:

```http
Authorization: Bearer <CRON_SECRET>
```

The scheduler should call this endpoint periodically (for example, once per minute). The endpoint is not public without the secret. Configure a Cloudflare Cron Trigger or another trusted scheduler to make this request. The trigger itself is not configured by this code change.

## Media requirements
- Media URLs must be public HTTPS URLs that the connected provider can fetch.
- Media posts must include `media_type` equal to `image` or `video`.
- Facebook supports text, image and video through the existing connector actions.
- Threads supports text and image here; video is rejected.
- YouTube and TikTok require video. TikTok publishing is reported as ready only when the existing Windsor.ai account is found and `WINDSOR_TIKTOK_MEDIA_DOMAIN_VERIFIED=true`; that flag must only be enabled after the media-host domain has actually been verified with the provider/platform.
- TikTok's existing direct OAuth routes are not a bypass for platform approval. TikTok's Content Posting API has separate product, scope, audit and intended-use requirements; this project does not claim direct posting through that API.
- The Social Studio now displays TikTok video-publishing readiness and Threads text/image connection status. The status check does not publish anything.
- YouTube uploads are private by default.

## Safety and status
Every post must first be approved in the website. This worker does not create approval or publish unapproved drafts. Provider acceptance is recorded per platform; it does not guarantee the platform has finished processing the media. If a request's outcome is uncertain, inspect the provider account before manually retrying.
