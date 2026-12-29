# Inbox monitoring milestone

## Current implementation
- `POST /api/social/youtube/inbox` checks top-level comment threads on the signed-in user's connected YouTube channel.
- Uses the existing encrypted YouTube OAuth connection and refresh flow from `functions/_lib/social-oauth.js`.
- Requires the connected account's `youtube.readonly` or `youtube.force-ssl` scope.
- Stores a per-user YouTube last-seen timestamp in `social_inbox_cursors`; the first check establishes a baseline and does not label historic comments as unread.
- Scans at most 10 pages per manual check. If more pages remain, it persists the YouTube page token and accumulated count so the next manual check resumes instead of advancing the cursor past unscanned comments.
- The UI hides partial counts while a scan is in progress and asks the user to press the check button again to continue.
- The check is manual only. It does not publish, reply, or modify comments.

## Provider limitations shown in the UI
- Facebook: current Meta authorisation requests Page listing, Page engagement and publishing permissions, but not the required comment-reading and messaging permissions.
- Threads: no authenticated Threads inbox/replies connection is configured.
- TikTok: current OAuth scope set does not include comment or inbox permissions.
- These platforms are marked unavailable; the UI does not invent zero counts.

## Database
- Migrations: `20261218000400_social_inbox_cursors.sql` and `20261218000500_youtube_inbox_pagination_state.sql`.
- Cursor table has RLS enabled, no browser-role grants, and service-role-only access.
- Pagination state columns were applied to the connected Supabase project and verified through a schema query.

## Not yet production-tested
- Endpoint and UI are on the feature branch only.
- YouTube API quota, channel comment permissions, live OAuth token refresh, and browser-to-API integration still require an authorised end-to-end test.
- Concurrent manual checks and expired page-token recovery still need hardening/testing.
- Do not deploy or claim all-platform inbox monitoring is active until provider permissions and end-to-end tests are completed.
