# IG Comment → DM bot

Someone comments **GOAL** on a @dorian.liriano post or reel → they get a private DM with the 13-Week Goal Map link → Kit takes it from there.

```
IG post ─► comment "GOAL" ─► Meta webhook ─► /api/webhook (Vercel) ─► Private Reply DM (Kit link)
                                                                  └─► public reply "Sent you a DM" (optional)
```

Official Instagram API only (webhooks + Private Replies). No scraping, no database, no dependencies.

**Live:** https://ig-comment-dm-rho.vercel.app (webhook: `/api/webhook`, privacy: `/privacy.html`). Auto-deploys on every push to `main`.

## Files

| File | What it does |
|---|---|
| `config/keywords.js` | Keywords, DM text, public replies. **The only file you edit day to day.** |
| `api/webhook.js` | The bot: verifies Meta's signature, matches keywords, sends the DM, logs. |
| `public/privacy.html` | Privacy policy + data deletion page (Meta requires one). Served at `/privacy.html`. |
| `test/local.mjs` | Offline test. Run `npm test`. |
| `.env.example` | List of the env vars to set in Vercel. |

## Behaviour

- Case-insensitive, whole-word match: `goal`, `GOAL!`, `the goal pls` match. `goals` does not.
- One DM per comment (Instagram itself also only allows one private reply per comment, within 7 days of it).
- If a DM fails, the bot answers Meta with a 500 so Meta sends the comment again, for up to 36 hours. A fixed token or a passed rate limit then delivers the DM. Already replied, older than 7 days and not eligible are final: no retry.
- Your own comments are ignored, so the bot never replies to itself.
- Every trigger is logged as one JSON line: commenter, keyword, time, `dm: success|fail`, and on failure the error, its Meta codes and `retry: true|false`.
- Bad webhook signature → 401, nothing sent.

## Add or change a keyword

Edit `config/keywords.js`, push. Example:

```js
{ keyword: 'GUIDE', dm: 'Here you go 👇\nhttps://...', publicReply: ['Sent! Check your DMs'] },
```

---

# Setup, step by step

Plan on about an hour for steps 1 to 6. App Review (step 7) then takes Meta a few days.

## 1. Check the Instagram account

1. @dorian.liriano is a **Professional** account (Business or Creator). ✅ already.
2. In the Instagram app: **☰ → Settings and activity → Account type and tools → Messaging tools → Message controls → Connected tools → Allow access to messages: ON.** Without this, DMs fail.

## 2. Create the Meta app

1. Go to [developers.facebook.com/apps](https://developers.facebook.com/apps) → **Create app**.
2. Use case: **Manage messaging & content on Instagram**. App type, if asked: **Business**.
3. Name it something plain, like `Dorian IG Replies`. Connect your business portfolio if asked.
4. In the app, open **Use cases → Instagram → Customize → Permissions and features**.
5. Make sure these are added (status "Ready for testing"):
   - `instagram_business_basic` (needed by the other two)
   - `instagram_business_manage_comments`
   - `instagram_business_manage_messages`
6. Copy the **App secret** from **App settings → Basic**.
7. **App roles → Roles → Add → Instagram Tester** → `dorian.liriano`. Accept at instagram.com/accounts/manage_access → **Tester invites**.

## 3. Get the access token

Meta now only offers **API setup with Unified login** for new apps (Customize → API setup with Unified login).

1. Under **1. Configure your app**, click **Create new configuration** → **Create from template** (system-user token, never expires).
2. Under **2. Generate access tokens**, **Add account** → @dorian.liriano if not listed, then **Generate token** and copy it. The bot sends it to graph.facebook.com (tokens starting with `IG` go to graph.instagram.com).
3. Turn on the **Webhook subscription** toggle for the account on that same row, if shown. (If there's no toggle, do the curl in step 5.)

## 4. Deploy to Vercel

1. Push this folder to a GitHub repo, then **Vercel → Add New → Project → Import** it. Framework preset: **Other**. No build command.
2. **Settings → Environment Variables**, add (Production):

   | Name | Value |
   |---|---|
   | `IG_APP_SECRET` | App secret from step 2.6 |
   | `IG_ACCESS_TOKEN` | Token from step 3.2 |
   | `IG_VERIFY_TOKEN` | Any random string you make up, e.g. from a password generator |
   | `PUBLIC_REPLY` | `on` or `off` (optional, default on) |

3. Redeploy so the variables load. Your webhook URL is `https://<your-project>.vercel.app/api/webhook`.
4. Check `https://<your-project>.vercel.app/privacy.html` loads. Replace `YOUR-CONTACT-EMAIL` in `public/privacy.html` first.

## 5. Connect the webhook

1. Back in **API setup with Unified login → 3. Configure webhooks**:
   - Callback URL: `https://<your-project>.vercel.app/api/webhook`
   - Verify token: the same `IG_VERIFY_TOKEN`
   - Click **Verify and save**. A green check means the GET handshake worked.
2. In the webhook fields list, **Subscribe** to `comments`.
3. If you didn't get a toggle in step 3.3, subscribe the account by running this once (paste your token):

```bash
curl -X POST "https://graph.facebook.com/v24.0/17841428175290519/subscribed_apps?subscribed_fields=comments" -H "Authorization: Bearer YOUR_TOKEN"
```

   It should return `{"success":true}`.

## 6. Test (development mode)

While the app is in Development mode, **only people with a role on the app** trigger it.

1. **App roles → Roles → Add People → Instagram Tester** → add a second Instagram account you own (or a friend's).
2. That account accepts: Instagram app → **Settings → Website permissions → Apps and websites → Tester invites**.
3. From that account, comment `GOAL` on one of your posts.
4. Expect: a DM with the link, and the public reply under the comment.
5. Check **Vercel → Project → Logs**, filter by `trigger`. You should see `"dm":"success"`.

Note: App Review wants a successful test call for each permission in the last 30 days. This test does that.

## 7. App Review (Advanced Access, so it works for all followers)

1. **App settings → Basic**, fill in:
   - App icon (1024×1024), Category (e.g. Business and pages), Contact email
   - Privacy Policy URL: `https://<your-project>.vercel.app/privacy.html`
   - User data deletion: **Data deletion instructions URL** → `https://<your-project>.vercel.app/privacy.html#delete`
2. If Meta asks for **Business Verification**, do it in Meta Business Suite → Settings → Security Center. It needs business docs and can take a few days, so start early.
3. **App Review → Requests** (or the Review section inside the Instagram use case) → request **Advanced Access** for:
   - `instagram_business_basic`
   - `instagram_business_manage_comments`
   - `instagram_business_manage_messages`
4. For each permission, write what it does. Plain and specific works best, e.g.:

   > **manage_comments:** Our app receives comment webhooks on posts owned by @dorian.liriano. When a comment contains a keyword the account owner set (for example "GOAL"), the app posts a short public reply ("Sent you a DM") on that comment. We only read comments on our own posts.
   >
   > **manage_messages:** When a commenter types the keyword, the app sends that person one Private Reply with the free resource they asked for. One message per comment, only in response to their comment. We never send unsolicited messages.
   >
   > **basic:** Used to identify our own account so the app ignores the owner's comments.

5. **Screencast** (one video can cover all three, 1 to 2 minutes, screen recording with captions or voiceover):
   1. Show the app dashboard with the webhook set to the Vercel URL and `comments` subscribed.
   2. On a phone, the tester account opens a @dorian.liriano post and comments `GOAL`.
   3. Show the DM arriving in the tester's inbox with the link.
   4. Show the public reply under the comment.
   5. Show the Vercel log line with `dm: success`.
   Say out loud or caption which permission each step uses.
6. Submit. Usually a few days. If rejected, the reviewer says why. Fix exactly that and resubmit.

## 8. Go live

1. After approval: switch the app from **Development** to **Live** (toggle at the top of the dashboard, or **Publish**).
2. Comment `GOAL` from any non-tester account to confirm.
3. Turn off ManyChat's comment automation for these posts, or people get two DMs.

---

# Maintenance

**Token:** the Unified-login system-user token doesn't expire. If it's ever revoked, generate a new one (step 3), paste it into Vercel's `IG_ACCESS_TOKEN` and redeploy.

**Logs:** Vercel → Project → Logs. Vercel only keeps runtime logs for a short time (about 1 hour on Hobby, longer on Pro). The lead itself lands in Kit, so that's your real record. If you later want a permanent log, add a Log Drain or send each trigger to a Google Sheet.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Verify and save" fails | `IG_VERIFY_TOKEN` in Vercel doesn't match, or you didn't redeploy after adding it. |
| Logs show `bad_signature` | Wrong secret. Use the App secret from App settings → Basic. |
| No log at all when someone comments | In Dev mode the commenter isn't a tester; or `comments` isn't subscribed (step 5); or the app isn't Live yet. |
| `dm: fail`, error mentions permissions | "Allow access to messages" is off (step 1.2), or Advanced Access isn't approved yet. |
| `dm: fail`, token invalid | Generate a new token (Maintenance). |
| Old comments don't trigger | Private replies only work within 7 days of the comment. |

## Test locally

```bash
npm test
```

Fakes Instagram and checks: webhook verification, signature check, keyword matching, one DM per comment, own comments ignored, failed DMs retried, final failures not.
