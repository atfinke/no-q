# No Q cutover runbook

**Status — hold production.** This branch targets [issue #2](https://github.com/atfinke/no-q/issues/2). The personal site coordinates one switchover with [Hanabi](https://github.com/atfinke/BarHanabi/issues/46) and [the website](https://github.com/atfinke/Personal-Vercel-Website/issues/12). Link directly from Games to `https://noq.andrewfinke.com/` after signoff. Each repository owns its releases. Keep the site, DNS, Free plan and repository deployment switch unchanged during rehearsal.

See [local results and remaining gates](cloudflare-results.md) for inventory, licensing, latency, usage and evidence limits.

## Runtime contract

| Resource | Responsibility |
| --- | --- |
| Worker `no-q` | Emits HTML and request-specific preview metadata at `/` and `/index.html`, routes same-origin APIs and WebSocket upgrades. These requests count toward Workers usage. |
| Static Assets `ASSETS` | Allowlisted modules, styles, dictionary, artwork, manifest, transfer page, sitemap and robots file. No private server directory. |
| D1 `DB` | Device-scoped saves, records, challenge ownership, attempts, read receipts and ordered results. The historical room tables are read-only import seeds. |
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

The preview runs at `http://127.0.0.1:4173/`. `QLESS_DB=:memory:` selects disposable state. The Node preview uses the same room state machine and a local SQLite adapter. `tools/legacy-room.mjs` exists only for regression fixtures covering the prior API and triggers. It is excluded from the deployment and preview.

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

The word list becomes public in the browser. The build rejects malformed or sample-sized production inputs, missing notices, counts below 50,000 and pin mismatches. Both copies contain the notice. Browser download integrity is tied to the build digest. Server lookups use binary search over a sorted constant. Release review must account for old challenge rolls and queued saves before approving a change. Existing committed layouts remain readable. Replaying a matching, already committed layout succeeds even after a dictionary change. New incompatible submissions stay local. No silent grandfathering of unverified new solves.

## Data rehearsal and cutover

1. **Get a consistent source.** Obtain a provider-supported private SQLite snapshot or equivalent lossless export that preserves row IDs, integer values, nulls, and the exact nine application tables. Confirm freeze and recovery controls. Obtain independent row totals at the same boundary. Reject partial pages or schema drift. Keep all snapshots and generated SQL encrypted at rest, outside the checkout, off chat and out of CI. Device hashes, raw seat tokens and invitations are sensitive.
2. **Rehearse offline.** Create a JSON object mapping each table name to its integer count. Build with the proposed dictionary. Run the commands below against a copy on a trusted machine. The tool checks schema, integrity, foreign keys, JSON, board validity, SQL statement size and totals. It imports into a fresh in-memory schema, compares row counts and SHA-256 digests in rowid order and flags incompatible boards by table. The staging directory must be new. The tool caps this path at 32 MiB of SQL. Any failure or incompatible challenge needs review.
3. **Rehearse identity recovery before retirement.** The old host must be able to serve the same self-contained transfer assets on its own origin and in the same tab as a resumable room. The new host must serve `/transfer.html`. Test this with synthetic profiles and real devices before authorization. A redirect alone loses access to origin storage.
4. **Prepare the final resources only on approval.** Use a dedicated empty D1 on Free, apply all migrations through 0009, check the final Worker without routing live requests and record the exact known-good build and backups. Confirm the deployment cannot attach an unintended hostname. Disable any competing release triggers. Reserve the final hostname, HTTPS certificate and DNS changes for the coordinator.
5. **Freeze, export and transfer once.** Stop old writes and outstanding requests, including old clients. Keep one authority per room. Repeat the verified snapshot procedure with frozen totals. Import the private SQL into the empty application tables with an authorized D1 file import. Never use replacement inserts or blindly replay a partial import. Export the restored target to SQLite, verify against the manifest and compare the aggregate report before accepting any traffic. Verify unread ordering, hidden times, comparisons, personal records and an unexpired room. On first valid admission the object reads the frozen board and seats, discards abandoned locks and becomes the sole authority. Expired rooms stay closed.
6. **Switch together.** Following explicit approval, the coordinator activates the final domain and Games link. Verify TLS, root metadata, three PNGs, old and new invitations, first-login transfer, Safari and standalone, and a two-client session. Retire old game execution. Decide the permanent old-link policy with the owner before launch. Preserve valid `?challenge=<code>` and `?room=<code>&from=<peer>` where the old host permits forwarding. Allowlist the destination and parameters. Never forward credentials. Keep recovery reachable for returning players if possible. Enable routine releases only after acceptance.
7. **Recover safely.** Before target writes, abort on any mismatch and leave the original authoritative. After target writes, stop releases, keep the old writer disabled, and roll back to a compatible known-good Worker using the same D1 and Room namespace. Do not reverse migrations or restore a stale database over accepted moves. For data corruption freeze again, compare backups and reconcile D1 with pending room deliveries. D1 Free provides a seven-day Time Travel window. Verify recovery on an isolated copy before replacing any data. Delete sensitive operator copies under the agreed retention policy.

```sh
node tools/snapshot.mjs stage /private/source.sqlite /private/counts.json /private/new-stage
node tools/accepted.mjs /private/source.sqlite
node tools/snapshot.mjs verify /private/restored.sqlite /private/new-stage/manifest.local.json
node tools/accepted.mjs /private/restored.sqlite
```

`stage` produces `import.local.sql` and `manifest.local.json` with mode 0600. It never performs the remote import. Preserve explicit rowids when producing the verification copy. Do not run a vacuum or use a dump that renumbers them.

## Player continuity

The 32-hex local `qless-device` credential is hashed using the existing SHA-256 device protocol. The server cannot recover the raw credential from a name or hash. Safari, Home Screen, private browsing and other devices may have independent histories. Back up each separately before clearing anything.

On the source open **Game History → Move your game** in the existing tab. Save the encrypted file and recovery code separately. The backup includes that profile's key, board and clock, Solo outbox, challenge attempts awaiting submission, invite cache, reading positions, settings and this tab's seats. The code is a fresh Web Crypto key. Files are authenticated with AES-GCM. Neither file contents nor keys are sent to the server. The file restores access to server history only once the matching database has moved.

On the new origin open `/transfer.html` before playing. A first launch in a standalone app can open the same link through History while its initial board is untouched. Restore, follow pending challenge and room links in that tab and confirm the games and records. A used destination refuses the import. There is no automatic profile merge. A seat in another tab needs its own recovery decision. Missing keys, volatile saves, expired seats and conflicting profiles must be resolved with the owner before cutover.
