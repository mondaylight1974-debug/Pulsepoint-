# Mr Light X — social platform capability and readiness matrix

Checked against official platform documentation on 18 December 2026. This matrix separates platform API capability from what is currently connected and tested in this project.

## Facebook Pages (Meta Graph API)
- Supported API capabilities: Page text/link posts, photo posts, video posts, Page feed reading, Page insights, and Page comment moderation where the Page role and permissions allow.
- Messenger conversations can be read and answered with a Page access token, the Page's MESSAGING task, `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, webhook subscriptions, and applicable app review.
- Page video/Reels/Stories publishing need their own endpoint-specific implementation and permissions; do not treat the current text/photo/video connector as proof these formats are enabled.
- Project status: existing Windsor publishing and analytics paths; Meta Graph OAuth exists for some functions, but the inbox permissions and webhook path are not enabled/verified here.

Official references:
- https://developers.facebook.com/docs/graph-api/reference/page/feed/
- https://developers.facebook.com/docs/graph-api/reference/page/photos/
- https://developers.facebook.com/docs/graph-api/reference/page/videos/
- https://developers.facebook.com/docs/graph-api/reference/page/conversations
- https://developers.facebook.com/docs/graph-api/reference/insights/
- https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages

## Instagram Professional accounts
- Supported API capabilities: publish media, Reels, manage/reply to comments, mentions, insights and professional-account metadata.
- Stories publishing is limited to eligible Business accounts. Consumer accounts are not supported by the Instagram Graph API.
- Messaging needs its own Instagram messaging permissions and eligible account/app setup.
- Project status: Meta connection and account detection are present; each publish, comments, insights and messaging permission still needs an authorised live test before being marked active.

Official reference:
- https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api

## Threads
- Official Threads API supports text, image, video and carousel publishing.
- Project's current Windsor connector path supports text and image only. The project does not yet have a tested official Threads OAuth publishing flow for video.
- Replies, moderation and insights must be added through supported Threads API endpoints and authorised scopes; do not infer them from the publishing connection.
- Project status: text/image provider path configured; official video/replies/insights integration not yet implemented or tested.

Official reference:
- https://www.postman.com/meta/threads/documentation/dht3nzz/threads-api

## TikTok
- Official Content Posting API supports direct posts and drafts for videos and photos. Direct post requires `video.publish`; draft upload requires `video.upload`. Direct posting requires creator-info lookup and user-visible privacy/interaction choices. Until the app passes TikTok's audit, direct posts are restricted to private visibility.
- TikTok requires a verified media-host domain for URL-based media transfer. The existing Pages.dev URL is not assumed to be verified.
- TikTok Display API supports profile information and public video lists with `user.info.basic` and `video.list`; `user.info.stats` can provide approved account statistics. `video.manage` supports selected editing/deletion management of the user's own posts after approval.
- The official API docs do not describe a general text-only status publisher or general private inbox/messages API in the reviewed scope list.
- Project status: Windsor video publishing path exists behind a media-domain verification gate, but it has not been live-tested. Official photo posting, drafts, status polling, profile/video listing and post-management are not yet integrated.

Official references:
- https://developers.tiktok.com/docs/en/content-posting-api-overview
- https://developers.tiktok.com/docs/en/content-posting-api-get-started
- https://developers.tiktok.com/docs/en/content-posting-api-get-started-upload-content
- https://developers.tiktok.com/docs/en/tiktok-api-scopes
- https://developers.tiktok.com/docs/en/display-api-overview
- https://developers.tiktok.com/docs/en/tiktok-api-v2-video-list/

## YouTube
- YouTube Data API supports video uploads, video/channel details, playlists, comments and live-broadcast management. YouTube Analytics API provides channel/video analytics with OAuth authorisation.
- Comment threads can be listed and replies can be inserted with the appropriate channel permissions. Some YouTube Posts/Community API comment methods are still limited to approved launch partners.
- Project status: Windsor channel analytics and video upload path exist; manual top-level comment scan exists on the feature branch. Reply/moderation, playlists and live-stream controls are not yet integrated/tested.

Official references:
- https://developers.google.com/youtube/data
- https://developers.google.com/youtube/apis
- https://developers.google.com/youtube/data/reference/rest/v3/commentThreads/list
- https://developers.google.com/youtube/data/reference/rest/v3/comments/insert

## LinkedIn
- Posts API supports text, images, video, documents and selected multi-image/poll formats. Comments, reactions, organization/page analytics and profile/page management are available through Community Management APIs for approved products and roles.
- Some member social read permissions are restricted to approved users.
- Project status: displayed as not connected; no publishing or inbox implementation is active.

Official references:
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-overview

## X
- X API supports creating and deleting posts and replying to posts. Additional reads, likes, analytics and Direct Message access depend on product tier, endpoint availability and explicit user scopes. Direct Messages are restricted to apps with user-authorised access.
- Project status: displayed as not connected; no publishing or inbox implementation is active.

Official references:
- https://docs.x.com/x-api/posts/manage-tweets/introduction
- https://help.x.com/en/rules-and-policies/x-api

## Domain and media-host decision
- Do not buy a domain or change DNS without the account owner's explicit choice and confirmation of any cost.
- First check whether an existing domain can be attached to Cloudflare Pages and verified by TikTok. If no domain is owned, choose and register one only after confirming its price and renewal cost.
- Add the chosen hostname as a Cloudflare Pages custom domain, publish the required verification file or DNS record as specified by TikTok, verify it in TikTok Developer Portal, and only then set `WINDSOR_TIKTOK_MEDIA_DOMAIN_VERIFIED=true` if the actual provider path accepts that verified URL.
- Never treat the feature flag itself as proof of verification.

## Deployment safety
- All changes remain on the feature branch and require review/testing before merge/deploy.
- Keep user approval before publishing or changing account settings.
- A platform capability is not an active project feature until its OAuth scopes, account role, provider route, webhook/cron (where needed), and a safe end-to-end test are complete.
