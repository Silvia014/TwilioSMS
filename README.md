# Scheduled Call Bridge

Schedule a phone call from a dedicated Twilio number. The app calls the recipient first, then rings your mobile and connects you when you answer. The recipient just picks up. Their caller ID is the Twilio number, and your mobile number stays private.

The scheduler and manual call command run locally. Live calling requires a configured Twilio account and an HTTPS endpoint.

## How it works

1. Enter the recipient’s number and choose a date, time, and time zone. The app stores the scheduled instant in UTC.
2. At the scheduled time, a background worker asks Twilio to call the recipient from the app’s voice-enabled number.
3. Twilio checks whether a person or voicemail answered. If it detects a person, it plays “Please hold while I connect your call” and dials the mobile number configured for the app.
4. When you answer, Twilio bridges the two calls. If the recipient is busy or doesn’t answer, or if detection reports voicemail or an unknown result, the app skips the call to your mobile.
5. If your mobile times out, the recipient hears a short message before the call ends. The schedule entry shows whether Twilio accepted the call request. Check Twilio’s call logs for the final phone outcome.

Voicemail detection adds a few seconds and can misclassify an answer. If your own voicemail picks up, Twilio can treat it as an answer too. Test the mobile ring timeout against your voicemail pickup time. [Twilio answering machine detection](https://www.twilio.com/docs/voice/answering-machine-detection) · [Twilio call bridging](https://www.twilio.com/docs/voice/twiml/dial)

## Tools

| Tool | What it does |
| --- | --- |
| Node.js and Express | Serve the scheduling form and handle Twilio webhooks. |
| HTML, CSS, and JavaScript | Show the form, upcoming calls, and call outcomes. |
| SQLite | Store schedules, call statuses, and Twilio call IDs on a persistent disk. |
| Background worker | Check for due calls and atomically claim each job so overlapping checks don’t dial twice. |
| Twilio Programmable Voice and Node SDK | Place the first call, detect voicemail, then use TwiML to dial your mobile and bridge the calls. |
| Dedicated Twilio voice number | Provide the caller ID for both calls. |
| HTTPS tunnel and an always-on host | Receive Twilio webhooks during local development and keep the scheduler running in production. |

## Setup for the first build

1. In Twilio Console, rent a number with **Voice** capability in the country you want to use. Confirm the monthly rental price and any verification requirements before buying. Budget for call usage on both legs. [Twilio phone numbers](https://www.twilio.com/docs/numbers-and-senders/phone-number-senders)
2. Configure the server with the Twilio account SID, API credentials, webhook signing credential, Twilio number, your mobile number, and the public HTTPS base URL. Store credentials in the server environment.
3. Require sign-in for the scheduling page and validate Twilio’s signatures on webhook requests. Store phone numbers in international format, including the country code. [Twilio webhook validation](https://www.twilio.com/docs/usage/webhooks/webhooks-security)
4. Use an HTTPS tunnel to test with two phones. Verify the scheduled time, caller ID, live conversation, voicemail, no-answer outcomes, and status updates.
5. Deploy the server and worker to an always-on host with persistent storage. If a call request times out after it may have reached Twilio, reconcile it before retrying to avoid a duplicate call.

The app assumes one user and one configured mobile callback number.

## Run the starter locally

Install Node.js 24 or later, then run:

```sh
npm ci
npm start
```

Set `APP_PASSWORD` to a strong password in `.env`, then open
http://127.0.0.1:3000/ and sign in as `scheduler` with that password.
The JSON health check at http://127.0.0.1:3000/health works regardless of
Twilio configuration. Use `npm run dev` to restart on source changes.

Once Twilio and the public HTTPS URL are configured, enter the recipient’s
number, date, time and time zone, then select **Schedule call**. You can
cancel a call before dispatch. The scheduler checks for due calls every
second while the process is running. A call that becomes more than five
minutes overdue expires. If dispatch is interrupted or unconfirmed, check
Twilio’s call logs before scheduling a replacement.

Keep the SQLite database on persistent storage when deploying. Set
`DATABASE_PATH` if the host uses a dedicated storage directory.

## Test the call bridge

The local starter now supports an immediate test call. Use two phones you can
answer or have permission to call.

1. Create a local `.env` file. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
   `TWILIO_PHONE_NUMBER`, and `CALLBACK_PHONE_NUMBER`. Use international format
   for both numbers. Keep `.env` private.
2. Start the server with `npm start` and expose port 3000 through an HTTPS tunnel.
   Set `PUBLIC_BASE_URL` to the tunnel’s HTTPS origin and restart the server.
3. Run `npm run call:test -- "$RECIPIENT_NUMBER"` after setting
   `RECIPIENT_NUMBER` to the authorised recipient’s number in international format. This places a real outbound call.
4. Answer the recipient phone, wait for the hold message, then answer your
   mobile. Verify two-way audio and that the dedicated number appears on the
   recipient’s caller ID. Repeat with the recipient going to voicemail and
   confirm that the callback phone stays quiet.

The test command uses the account auth token for both API authentication and
webhook signature validation. Keep the server and tunnel running throughout
the test.

## Try the scheduler without making a call

With `APP_PASSWORD` set in `.env`, run `npm run demo` and open
http://127.0.0.1:3001/. Sign in as `scheduler`. Enter a test recipient and
choose a time a minute or two ahead. The call changes from **Scheduled** to
**Simulated call completed** when it comes due.

Demo calls use a separate, in-memory queue that clears when the demo stops.
The demo worker never sends a call request to Twilio.

## Keep production scheduling running

For local scheduling, keep the app process running and your Mac awake. For
real calls, keep the HTTPS tunnel running too. For unattended use, run the
app on an always-on host with automatic restarts, persistent disk for SQLite
and a stable public HTTPS URL. Use that URL as `PUBLIC_BASE_URL`.

## Repeat a call

Enter an optional name and purpose for your own reference. Twilio receives
neither field. Choose the first date, time and time zone, then use **Repeat**
to set an interval in days, weeks or months. **Stop repeating** cancels the
next occurrence and ends the series.

Repeats use the first call’s local hour. A monthly series uses the original
day of the month, or the last day when a month is shorter. If a repeat falls
in a daylight-saving gap it moves forward by the gap. For a repeated hour,
it uses the earlier instance. After downtime, the scheduler skips missed
dates instead of calling repeatedly to catch up.

### Deploy to Render

Import this repository as a Blueprint. It creates a single paid web service
in Frankfurt with a 1 GB persistent disk for the SQLite database. Enter
`APP_PASSWORD`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
`TWILIO_PHONE_NUMBER`, and `CALLBACK_PHONE_NUMBER` in Render’s environment
settings. Render supplies the public HTTPS URL through `RENDER_EXTERNAL_URL`.
Set `PUBLIC_BASE_URL` explicitly if you want Twilio to use a custom domain.

After deployment, verify that `/health` responds and the scheduler requires
sign-in. Once paid Voice calling is configured, verify a real scheduled call
with the local server stopped. The hosted database starts empty unless you
transfer your schedules.

### Deploy on Cloudflare’s free plan

The Cloudflare version uses the same form and recurrence rules. A Worker
serves the app and handles Twilio webhooks. D1 stores schedules and a Cron
Trigger checks once per minute for due calls. Expect minute-level scheduling,
with possible delays from the hosting platform.

1. Run `npm ci` and sign in with `npx wrangler login`.
2. Create the database with `npx wrangler d1 create twilio-schedules`. Put the
   assigned database ID in `wrangler.jsonc`, replacing the placeholder.
3. Run `npx wrangler d1 migrations apply DB --remote`.
4. Set the scheduler password with `npx wrangler secret put APP_PASSWORD`.
5. Run `npx wrangler deploy` and open the resulting HTTPS URL. Sign in as
   `scheduler` and schedule a demo call a few minutes ahead.

The deployment starts in demo mode and uses a separate set of demo rows in
D1. Switching to live mode cannot dispatch demo schedules. To enable live
calls, configure the upgraded Twilio account, voice number and callback,
set `PUBLIC_BASE_URL` to the Worker’s HTTPS origin, and redeploy with
`DEMO_MODE` set to `0`. Store account credentials with
`wrangler secret put`. Existing SQLite schedules are local and would need
to be recreated or migrated.
