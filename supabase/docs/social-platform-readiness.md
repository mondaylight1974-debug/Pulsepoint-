# Social platform readiness

This page describes the capabilities already wired into the Mr Light X scheduled-delivery worker. A platform shown in the caption generator is not automatically a connected publishing destination.

| Platform | Scheduled publishing in this branch | Media | Current dependency |
| --- | --- | --- | --- |
| Facebook Pages | Yes | Text, image, video | Existing Windsor.ai Page connection |
| Threads | Yes | Text, image | Existing Windsor.ai Threads connection; no video |
| YouTube | Yes | Video | Existing Windsor.ai channel connection |
| TikTok | Yes, conditionally | Video | Existing Windsor.ai TikTok account and verified media-host domain setting |
| Instagram | No | Drafts only in this project | A separately approved publishing integration would be needed; this branch does not add it |
| LinkedIn | No | Drafts only in this project | A separately approved publishing integration would be needed |
| X | No | Drafts only in this project | A separately approved publishing integration would be needed |

## Important TikTok conditions
- The worker uses the existing Windsor.ai TikTok connector action; it does not silently switch to a different account or provider.
- Video publishing is rejected unless `WINDSOR_TIKTOK_MEDIA_DOMAIN_VERIFIED=true`.
- Only set that server-side flag after the actual media-host domain has been verified for the relevant provider/TikTok workflow.
- The Social Studio status endpoint checks whether the Windsor.ai account is available and whether the server-side verification flag is enabled. It does not perform a live publish test.
- TikTok's official Content Posting API requires its Content Posting API product, approved scopes and creator-facing consent/setting UX. Unreviewed direct posts are private-only. TikTok's content-sharing guidelines also restrict private/team-only utility apps; do not bypass those requirements. See TikTok's official developer documentation before pursuing a public, compliant product integration.

## Inbox status
- YouTube top-level comments: manual check is implemented.
- Facebook messages/comments, Threads replies and TikTok inbox/comments: not enabled in this project until the relevant provider scopes, review and supported endpoints are in place.

## Deployment status
All work described here remains on the feature branch until review and deployment. The scheduler trigger and provider end-to-end tests are not configured. No post has been sent by these changes.
