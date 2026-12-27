# No Q cutover runbook

**Status — hold production.** This branch targets [issue #2](https://github.com/atfinke/no-q/issues/2). The personal site coordinates one switchover with [Hanabi](https://github.com/atfinke/BarHanabi/issues/46) and [the website](https://github.com/atfinke/Personal-Vercel-Website/issues/12). Link directly from Games to `https://noq.andrewfinke.com/` after signoff. Each repository owns its releases. Keep the site, DNS, Free plan and repository deployment switch unchanged during rehearsal.

See [local results and remaining gates](cloudflare-results.md) for licensing, latency, usage and evidence limits.

## Runtime contract

| Resource | Responsibility |
| --- | --- |
| Worker `no-q` | Emits HTML and request-specific preview metadata at `/` and `/index.html`, routes same-origin APIs and WebSocket upgrades. These requests count toward Workers usage. |
| Static Assets `ASSETS` | Allowlisted modules, styles, dictionary, artwork, manifest, sitemap and robots file. No private server directory. |
| D1 `DB` | Device-scoped saves, records, challenge ownership, attempts, read receipts and ordered results. The six application tables start empty. |
| SQLite Durable Object `Room` | One object per opaque room code via `ctx.exports.Room.getByName`. Keep this class and namespace stable across releases. |
| Rate limit `CREATE_LIMIT` | Namespace 2421, 12 new rooms per minute per connecting IP at a location. Reserve this namespace with the coordinator. This is abuse mitigation, not a global usage ceiling. |

Solo renders, validates and queues saves locally. A solve goes to storage before the API call. Two saves can be in flight per drain. A transient failure stops that batch, while a rejected layout stays visible and does not block other saves. Reload, online, foreground and history open allow retries. Challenge submissions preserve the first arrangement and finish timestamp. The client asks for an acknowledgement on submit and downloads boards only for comparisons. An open comparison checks for additions a limited number of times. Reopening refreshes it. The unread dot updates on activity or foregrounding.

Together uses HTTP for admission, resume and leave. WebSockets carry subsequent actions. The server checks the browser origin and receives the seat token via the subprotocol header. Keep that header and device credentials out of logs. A room lasts 24 hours and accepts eight seats. Changed motion is sent at roughly 20 Hz with a 60-frame/s inbound ceiling per socket. Local rendering follows animation frames. Remote poses use interpolation and a spring. An ordered grab, release, drop or roll bypasses motion throttling.

The object uses the Hibernation API and synchronous SQLite-backed KV. Socket attachments hold the active leases. A closed or replaced socket releases them. Pointers never enter D1 or the room row. The room stores the accepted board and pending solution together before broadcasting. One idempotent SQL statement inserts all recipients with the existing device, game and layout key. Replays of an interrupted delivery retain a single copy. Retries back off through seven delays, then wait for a UTC reset with jitter. Pending work survives expiry. An alarm removes expired state after delivery. Reconnects stop after five attempts and offer manual rejoin. A new socket receives the current authoritative snapshot.

## Local rehearsal

Use Node 24, a clean checkout and loopback. Run commands from the repository root. Local CLI state and generated build directories are disposable. Keep real data out of these tests.

```sh
npm ci --ignore-scripts
npm test
node_modules/.bin/cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --dir drizzle --local
npm run test:edge
node_modules/.bin/cf deploy --prebuilt --dry-run
node_modules/.bin/playwright install chromium
npm run test:browser
npm run test:realtime
npm run test:load
npm run test:motion
QLESS_HOST=127.0.0.1 npm run dev
```

The preview runs at `http://127.0.0.1:4173/`. `QLESS_DB=:memory:` selects disposable state. The Node preview uses the same room state machine and a local SQLite adapter. The default preview file is `no-q.local.sqlite`. Use a fresh local state directory for the initial D1 schema.

The simulator binds random loopback ports. For a private full-list rehearsal set `QLESS_WORDLIST` and `QLESS_WORDLIST_NOTICE` to approved local inputs, run `npm run build:edge`, `node tools/verify-build.mjs`, `node tools/full-list.cjs` and the dry run above. The full-list smoke selects a playable twelve-letter word absent from the sample. Clear those variables and rebuild with the sample afterward. Never upload the generated directories as CI artifacts.

## Release controls

`.github/workflows/no-q.yml` checks PRs and main with the example list and no production credentials. Only trusted main pushes in `atfinke/no-q` can deploy. Require protected main and restrict the production environment to main. Set up required reviewers for initial activation. Keep repository variable `NOQ_DEPLOY` unset until owner signoff. The release job serializes runs, checks the current main SHA, applies pending additive migrations in order, then deploys the prebuilt bundle. A failure stops the chain. A successful schema change must remain compatible with the previous Worker.

| Setting | Source |
| --- | --- |
| `QLESS_HOME` | Pinned to `https://noq.andrewfinke.com` in production. No route or DNS management in the repo. |
| `QLESS_DATABASE_ID` | Production environment variable for the final D1 database. The local placeholder is rejected. |
| `QLESS_WORDLIST_URL`, `QLESS_NOTICE_URL` | Environment secrets containing private HTTPS sources for the authorized files. The runner downloads them into its temporary directory. |
| `QLESS_WORDLIST_SHA256`, `QLESS_NOTICE_SHA256`, `QLESS_WORD_COUNT` | Environment variables for reviewed input byte digests and unique playable word count. |
| `QLESS_WORDLIST_APPROVED` | Set to `browser-and-server` only after distribution rights and game compatibility are approved. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Environment secrets scoped to this account. Grant the release step only the Workers and D1 permissions required for deployment and migrations. Keep DNS and billing permissions out. |

The word list becomes public in the browser. The build rejects malformed or sample-sized production inputs, missing notices, counts below 50,000 and pin mismatches. Both copies contain the notice. Browser download integrity is tied to the build digest. Server lookups use binary search over a sorted constant. When changing the dictionary after launch, review active rooms, challenges and pending saves. Committed layouts remain readable and replaying a matching save is idempotent.

## Fresh launch and recovery

The owner chose a fresh start at the new address. The existing deployment, its database and player devices remain untouched during preparation. Old history, records, unfinished games, pending saves, invites and seats stay on the old origin. A player who wants to share a game after launch needs a new invitation.

1. **Rehearse locally.** Use a new database and apply `drizzle/0000_no_q.sql`. It creates six empty tables for saved solutions and challenges plus their indexes and triggers. The application never reads old room tables. Each room starts in its own SQLite Durable Object.
2. **Verify a clean start.** Use a browser with prior game keys present. Confirm the new app leaves those keys alone and opens an empty history. Test a new Solo solve offline, retry online, check records after reload, submit a challenge, and reconnect both players after a shared move. Cover Safari and Home Screen separately.
3. **Prepare only after approval.** Use a new dedicated D1 database and a new room namespace on Free. Check the database ID against the intended account. Apply the baseline once to an empty database. Never run it on the existing site or a previous rehearsal database. Subsequent releases add compatible, ordered migrations. Keep the automatic deployment switch off until cutover is approved.
4. **Switch together.** The coordinator activates the domain, HTTPS and Games link after all three projects are ready. Verify root metadata, all three images, new invitation URLs and gameplay. If the old domain will redirect, point to the new homepage without carrying obsolete invitation parameters. Retire the prior deployment only with separate authorization.
5. **Roll back code safely.** Keep the same D1 binding and room namespace across releases. Stop further releases and use a known-good compatible Worker revision if necessary. Preserve all games created since launch. Never clear tables, replace live data with a stale copy or recreate the room namespace as part of a code rollback.

## Storage

The browser uses `noq-` keys for its board, settings, random device key and retry queues. Room seats are tab-scoped. The server derives a SHA-256 lookup value from the device key to keep history separate. D1 stores readable game fields and JSON, and room objects store ordinary structured data. The app needs no game-data encryption key, passphrase or recovery code. Keep HTTPS, secure WebSockets and the platform’s storage protections enabled. Avoid logging credentials, raw invitations and boards.
