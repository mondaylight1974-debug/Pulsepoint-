# Mr Light X

Mr Light X is a personal AI operations assistant for business development, job discovery, social media planning, email management and Telegram control.

## Principles
- Start with free tiers and avoid paid services until the owner approves a cost.
- Research and draft automatically; gate external actions behind explicit approval, except routine prospect conversations within a time-limited permission policy.
- Keep an activity and approval history.
- Support Telegram first, with WhatsApp as a later integration.
- Treat email as a first-class channel for client enquiries, outreach drafts, replies and notifications.
- Never store API keys or passwords in source control.

## Repository
- `public/`: static dashboard.
- `functions/api/`: Cloudflare Pages Functions.
- `supabase/migrations/`: database schema and row-level security.

## Release 2.1 — Job Finder\n- Search shortcuts for Google Jobs, LinkedIn Jobs, Indeed, Wellfound and Remote OK. Search results are opened on the providers' websites; the app does not claim to fetch or verify live listings itself.\n- Save an opportunity with its employer, location, source URL and notes to the signed-in user's task records.\n- Saved opportunities are loaded across devices through the authenticated Supabase task API and can be filtered in the Job Finder.\n- Applications are never submitted automatically. Check employer legitimacy and age/education requirements before sharing personal information.\n\n## Initial backend foundation
- `GET /api/health`: reports whether required Supabase settings exist, without exposing credentials.
- `GET /api/tasks`: lists the signed-in user's recent tasks through Supabase RLS.
- `POST /api/tasks`: creates a queued task for the signed-in user.
- `supabase/migrations/202612160001_initial_mr_light_x.sql`: initial user-owned tables and RLS policies.

The general task API stores requests but does not execute arbitrary AI tasks. Telegram has a dedicated Facebook Page workflow with natural-language intent handling, action previews, and plain `APPROVED` / `CANCEL` replies. Only one pending Facebook action is allowed per chat to reduce accidental approvals. Facebook publishing requires the Windsor API secret and a verified connected Page. Personal-profile publishing is not supported by the current Page connection; personal-profile requests are not routed to the SmartWebDev Page.

## Setup required
1. Create or select a dedicated Supabase project for Mr Light X.
2. Apply the SQL migration in the Supabase SQL editor or through the Supabase CLI.
3. Set Cloudflare Pages environment variables:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY` (publishable/anon key only; never a service-role key)
4. Add Supabase Auth UI/session handling before using the task API from the dashboard.
5. Configure Gemini and Telegram credentials as server-side Cloudflare secrets only.
6. Add `WINDSOR_API_KEY` as a Cloudflare Pages Production secret. The SmartWebDev Facebook Page is connected in Windsor.ai under account ID `1314292138434129`; Mr Light X verifies access through the Windsor API before enabling publishing. Optionally set `WINDSOR_FACEBOOK_ACCOUNT_ID` if the connected Page account changes.

## Security and permissions
- All user-owned database tables have Row Level Security enabled.
- Browser requests must carry the signed-in user's Supabase access token.
- Never expose a Supabase service-role/secret key in browser code.
- Email sending, job submissions, social publishing, spending and contractual commitments require approval.
- Routine prospect conversations must be covered by a narrowly scoped, time-limited permission grant, with STOP/revocation and audit logging.
- Store provider credentials only in Cloudflare secrets or the provider's secure environment settings.
- Facebook posts from Telegram require the exact `APPROVED` reply after one complete draft is displayed; `CANCEL` discards it.

## Deployment
Connect this private repository to Cloudflare Pages with:
- Framework preset: None
- Build command: leave blank
- Build output directory: `public`
- Root directory: repository root

Cloudflare Pages Functions in `functions/` are deployed alongside the static site when the repository is connected correctly.

## Current status
The frontend and backend scaffold are in GitHub. The Supabase organization is visible, but project creation is currently blocked by the account's active free-project limit. No live database or external integrations are claimed as connected yet.
