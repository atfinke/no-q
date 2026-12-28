# No Q on Cloudflare

[Play No Q](https://noq.andrewfinke.com/) · [Run locally](../README.md#run-locally) · [Measurements and Free budget](cloudflare-results.md)

No Q launched with fresh storage on 27 December 2026 UTC. There is no import from the old site. Preserve the live database, room namespace and browser keys on every release. No Q releases independently from Hanabi and the [portfolio](https://www.andrewfinke.com/).

## Runtime contract

| Resource | Responsibility |
| --- | --- |
| Worker `no-q` | Emits HTML and request-specific preview metadata at `/` and `/index.html`, routes same-origin APIs and WebSocket upgrades. These requests count toward Workers usage. |
| Static Assets `ASSETS` | Allowlisted modules, styles, dictionary, artwork, manifest, sitemap and robots file. No private server directory. |
| D1 `DB` | Device-scoped saves, records, challenge ownership, attempts, read receipts, ordered results and private play summaries. |
| SQLite Durable Object `Room` | One object per opaque room code via `ctx.exports.Room.getByName`. Keep this class and namespace stable across releases. |
| Rate limit `CREATE_LIMIT` | Namespace 2421, 12 new rooms per minute per connecting IP at a location. The Free quotas apply across the account. |

Solo renders, validates and queues saves locally. A solve goes to storage before the API call. Two saves can be in flight per drain. A transient failure stops that batch, while a rejected layout stays visible and does not block other saves. Reload, online, foreground and history open allow retries. Challenge submissions preserve the first arrangement and finish timestamp. The client asks for an acknowledgement on submit and downloads boards only for comparisons. An open comparison checks for additions a limited number of times. Reopening refreshes it. Likes use the caller’s challenge-local completed board identity and an explicit like/unlike write, deduplicated by a primary key. Only the creator and accepted solvers can read or change reactions; responses contain the total and caller’s own like state, never the voter identities. Private attribution remains in the reaction table. The existing bounded comparison poll refreshes likes for up to 50 nearby boards at a time; opening Compare again refreshes all pages. Likes do not affect scores, history, unread-board notifications or analytics. Migration 0002 adds only the reaction table and can be applied before activating the new Worker. The unread dot updates on activity or foregrounding.

Together uses HTTP for admission, resume and leave. WebSockets carry subsequent actions. The server checks the browser origin and receives the seat token via the subprotocol header. Keep that header and device credentials out of logs. A room lasts 24 hours and accepts eight seats. Changed motion is sent at roughly 20 Hz with a 60-frame/s inbound ceiling per socket. Local rendering follows animation frames. Remote poses use interpolation and a spring. An ordered grab, release, drop or roll bypasses motion throttling.

The object uses the Hibernation API and synchronous SQLite-backed KV. Socket attachments hold the active leases. A closed or replaced socket releases them. Pointers never enter D1 or the room row. The room stores the accepted board and pending solution together before broadcasting. One idempotent SQL statement inserts all recipients with the existing device, game and layout key. Replays of an interrupted delivery retain a single copy. Retries back off through seven delays, then wait for a UTC reset with jitter. Pending work survives expiry. An alarm removes expired state after delivery. Reconnects stop after five attempts and offer manual rejoin. A new socket receives the current authoritative snapshot.

## Play statistics

Only the local operator calls [report(query)](../tools/stats.mjs). Supply an asynchronous read-only function taking SQL and a positional parameter array and returning rows. The report covers today and the previous 27 UTC dates. It reads aggregate counts from D1 on demand. Never publish the output, expose the query function in a Worker, or give a browser access to D1.

- **Solo** starts on the first changed placement. One random ID identifies the roll. The browser sends version 1 summaries at the first move, new solutions, explicit rerolls and when leaving or hiding an active board. Updates replace an older revision. Counters include moves, manual Word Checks, dictionary outages, distinct layouts, a sorted letter set, first solution dimensions and elapsed time from the game clock when visible. The optional `rejected` flag means a complete connected crossword contained a word outside the dictionary before the first solve. Failed dictionary requests do not count. Existing checkpoints carry the flag without transmitting the attempted words. Older summaries lack this field and are excluded from recovery rates. A reroll without a solve counts as abandonment. Other unfinished rolls may resume. Offline delivery retains up to eight summaries for seven days. Client data can be missing or inaccurate.
- **Together** counts a room at creation, fill when two seats connect concurrently and a round at the first changed placement with two or more connected seats on an unsolved board. The server tracks peak seats during actions, profiles, contributors, moves, distinct solutions, resume requests and first solve time since that shared start. A carried win cannot give the room a second first solve. Later moves can outlive other players' connections. Each room keeps intermediate counts with the existing state, then submits a revision on the first move, participant changes, a second contributor’s first move, solves, a reroll or expiry. Solver totals come from the room. Extra copies in player histories do not add solves.
- **Challenges** use the original invitation and recipient records. Creation time is the server timestamp when it saved the invitation. Each recipient can start once. An attempt implies an open. Owner opens and link previews are excluded. The first recipient solve counts once per invitation, and each accepted attempt counts once in the individual funnel. First-page recipient comparisons count once. Both the one-day and seven-day views use invitations at least seven days old and measure from creation. Historical views have no timestamp before the migration. The all-window view includes current invitations.
- **Profiles** use a random No Q browser ID separate from all access keys. New IDs last until browser storage is cleared or evicted. Older IDs with a recorded expiry rotate once on expiry. Opening another browser or clearing storage can count the same person twice. Per-mode returns count profiles that played on multiple UTC dates in the period. Together counts contributors, excluding spectators. The private cohort report combines the first Solo placement, Together rolls with a contribution and new challenge starts. These are browser profiles, counted separately from challenge history. After an accepted new attempt, the Worker records at most one challenge activity row per profile and UTC date in qmetrics. This uses the existing start request and a background write. The row has no board, invitation, name, device key or precise time. Previews, retries, resumes and earlier challenge records do not add play days. The first new Solo roll after a tagged portfolio arrival receives a fixed source category. The game removes both tags before sharing. The word list in the report counts occurrences in saved digital layouts, deduplicated by game and arrangement. It excludes physical imports and challenge submissions.
- **Cost and operation** use the existing database and Worker. The same-origin POST route `/api/play` limits a batch to eight rolls and applies `PLAY_LIMIT` at 60 requests per minute per IP per location. No motion frames, automatic definition fetches or idle heartbeats trigger analytics. Roll and room summaries have no scheduled deletion. The 28-day report window only limits queries. Monitor storage in the operations report and archive before the shared game database reaches the 500 MB D1 Free limit. Saved boards, invitations and challenge history are independent of the summaries. Monitor `play_metric_failed`, `challenge_metric_failed`, `comparison_metric_failed`, `room_save_pending` and `request_failed` in Worker logs.

## Local checks

Use Node 24, a clean checkout and loopback. Run commands from the repository root. Local CLI state and generated build directories are disposable. Keep real data out of these tests.

```sh
npm ci --ignore-scripts
npm test
node_modules/.bin/cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --dir drizzle --local
npm run test:edge
node_modules/.bin/cf deploy --prebuilt --dry-run
node_modules/.bin/playwright install chromium
npm run test:browser
node tools/full-list.cjs
npm run test:realtime
npm run test:load
npm run test:motion
npm run dev
```

The preview runs at `http://127.0.0.1:4173/`. `QLESS_DB=:memory:` selects disposable state. The Node preview uses the same room state machine and a local SQLite adapter. The default preview file is `no-q.local.sqlite`.

The simulator binds random loopback ports. The full-list check selects a twelve-letter word absent from the sample, checks it in a real browser worker, saves a board through the bundled Worker and reads it from simulated D1. Local tests and the prebuilt dry run require no Cloudflare account. Rebuild after running tests before preparing a release.

## Production build and D1 setup

Use Node 24 and the pinned `cf` CLI. Production already has a `no-q` database with the baseline `drizzle/0000_no_q.sql` recorded in `d1_migrations`. The `DB` binding takes its UUID. Keep later schema changes additive and ordered so the previous Worker can still read new data.

To check a production build without changing Cloudflare resources, set `QLESS_DATABASE_ID` to the existing production UUID in your environment and run these commands from a clean checkout.

```sh
npm ci --ignore-scripts
npm run build:production
node_modules/.bin/cf deploy --prebuilt --dry-run
```

The build verifies the canonical origin, production bindings, bundled dictionary, notices and browser/server parity. Deploy the Worker and Static Assets from the same build. The Worker generates the page HTML.

## GitHub releases

[No Q](../.github/workflows/no-q.yml) checks PRs and pushes to main without deployment credentials. The first release was deployed directly. Automatic deployment requires the following GitHub settings. Restrict the `production` environment to trusted main pushes. Configure it before setting the repository switch.

| Scope | Setting |
| --- | --- |
| Production variable | `QLESS_DATABASE_ID` contains the UUID of the existing `no-q` database. |
| Production secrets | `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Restrict access to the intended account, Workers releases and D1 migrations. Keep DNS and billing access out. |
| Repository variable | Set `NOQ_DEPLOY=enabled` to deploy after a successful main push. Unset it to pause future deployments. |

The release job checks the production build, performs a dry run, rejects stale commits, verifies the target database is named `no-q`, applies pending D1 migrations and deploys the verified bundle. Releases run one at a time. The [pinned ESDB dictionary](../dictionary/README.md) includes the [ESDB and COCA notices](ESDB-NOTICE.txt), also served at `/wordlist-notice.txt`.

## Verification and rollback

- Verify HTTPS, the canonical URL, invite artwork, and one Solo save through reload. Check two independent browsers joining, moving and reconnecting in Together. Test a challenge submission and comparison. Check Safari and Home Screen sessions separately on iPhone.
- Watch the account-wide [usage thresholds](cloudflare-results.md#shared-free-budget), errors and retries. Include other Workers in the same account.
- For rollback, pause publication and select the last compatible Worker revision on the same D1 database and room namespace. Preserve all moves and saves accepted since release.

## Storage

The browser uses `noq-` keys for its board, settings, random device key and retry queues. Room seats are tab-scoped. The server derives a SHA-256 lookup value from the device key to keep history separate. D1 stores readable game fields and JSON, and room objects store ordinary structured data. The app needs no game-data encryption key, passphrase or recovery code. Keep HTTPS, secure WebSockets and the platform’s storage protections enabled. Avoid logging credentials, raw invitations and boards.
