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
- The Edge Function enforces server-side limits per network identifier: 60 reads/minute, 60 page-view writes/minute, 10 likes/hour and 3 comments/hour. Network identifiers are SHA-256 hashed before being stored; raw IP addresses are not persisted. A per-visitor comment cooldown is an additional check.
- Request bodies are limited to 12 KB, JSON content type is required, a honeypot filters basic bots, and requests with a browser Origin other than `https://kha-phan.github.io` are rejected.
- Guestbook comments require Cloudflare Turnstile server-side verification. The function checks the one-time token, expected hostname (`kha-phan.github.io`) and action (`guestbook`). If `TURNSTILE_SECRET` is missing or verification fails, comments are rejected (fail closed).
- Turnstile is free for this small portfolio use case. Create one **Managed** widget in Cloudflare Turnstile and allow only hostname `kha-phan.github.io`. No Cloudflare DNS migration or paid Cloudflare plan is needed. Add the resulting secret as `TURNSTILE_SECRET` in Supabase Dashboard → Edge Functions → Secrets. Never commit the secret or paste it into source code.
- The Turnstile site key is public and belongs in the browser only when the Guestbook UI is intentionally re-enabled. The widget must use action `guestbook`; submit its response token as `turnstile_token` with the comment request. Do not enable the form until both the site key and secret are configured and an end-to-end test passes.
- The frontend integration lives in `assets/js/guestbook.js`; its `GUESTBOOK_ENABLED` flag is deliberately `false`, and the matching section in `index.html` is hidden. The public Turnstile site key is configured in that client file; no secret is included in the repository. Enable the flag and remove the `hidden` attribute only after a real-browser end-to-end test passes.
- The Guestbook UI remains hidden by design. The server-side verification path is deployed, but the browser widget and end-to-end form test are intentionally pending setup of the Cloudflare widget and the decision to re-enable the UI.
- Rate-limit rows older than two days can be cleaned up by calling `public.cleanup_portfolio_rate_limits()` with a privileged server-side connection. Do not expose that function to anonymous clients.
- Email alerts are optional and are not required for the portfolio engagement flow. Leave Resend unconfigured to avoid introducing another service or possible cost. If configured later, alerts for likes are sent only for the first like from a browser token; repeat clicks do not create duplicate likes.
