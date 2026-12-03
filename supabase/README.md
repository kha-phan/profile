# Portfolio engagement backend

The website remains a static GitHub Pages site. Visitor counters, likes, moderated comments and email alerts use a small Supabase Edge Function so no private credentials are shipped to the browser.

## What it does

- Records anonymous page visits using a random browser token (no IP address, device fingerprint or precise location is collected).
- Counts one like per browser token.
- Stores guestbook comments as pending moderation; only approved messages are displayed.
- Sends an email when a new like or comment is recorded. Page views are counted silently to avoid inbox spam.
- Keeps the Supabase service-role key and Resend API key server-side.

## One-time setup

1. Create a Supabase project.
2. Apply the database migrations in `supabase/migrations/` in version order (or use the already-provisioned project). The engagement schema and server-side rate-limit function are managed by these migrations.
3. Install the Supabase CLI, authenticate, link your project, then deploy:
   ```bash
   supabase link --project-ref YOUR_PROJECT_REF
   supabase functions deploy portfolio-event
   ```
4. Configure Edge Function secrets:
   ```bash
   supabase secrets set RESEND_API_KEY=re_xxx
   supabase secrets set NOTIFY_EMAIL=YOUR_PRIVATE_NOTIFICATION_ADDRESS
   supabase secrets set FROM_EMAIL="Portfolio <notifications@your-verified-domain.com>"
   ```
   The platform provides `SUPABASE_URL` and the server-side key to the function runtime. The function supports the modern `SUPABASE_SECRET_KEYS` environment variable and falls back to the legacy `SUPABASE_SERVICE_ROLE_KEY`. Verify your sender domain with Resend before sending.
5. In `index.html`, set `PORTFOLIO_API_URL` to
   `https://YOUR_PROJECT_REF.supabase.co/functions/v1/portfolio-event`
   and `PORTFOLIO_PUBLIC_KEY` to your project's publishable/anon key. This key is intended for browser use; never use the service-role key.
6. Commit and push the updated `index.html` to the branch you deploy with GitHub Pages.

## Approving comments

Open **Table Editor → portfolio_comments** in Supabase. Set `approved = true` for messages you want to show publicly. Unapproved messages remain private and the website only fetches approved comments.

## Notes

- The counters are aggregate totals, not a visitor identity dashboard. The random token is stored in the visitor's browser and can be reset by clearing site data.
- The Edge Function enforces server-side limits per network identifier: 60 page-view writes/minute, 10 likes/hour and 3 comments/hour. Network identifiers are SHA-256 hashed before being stored; raw IP addresses are not persisted. The comment cooldown remains as an additional check.
- Request bodies are limited to 12 KB, JSON content type is required, and a honeypot field helps filter basic bots. These controls reduce abuse but do not replace CAPTCHA/Turnstile for a public launch.
- Rate-limit rows older than two days can be cleaned up by calling `public.cleanup_portfolio_rate_limits()` with a privileged server-side connection. Do not expose that function to anonymous clients.
- Configure your Supabase project's allowed origins / platform security settings for your deployment domain where applicable.
- Email alerts for likes are sent only for the first like from a browser token; repeat clicks do not create duplicate likes.
