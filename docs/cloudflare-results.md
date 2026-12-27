# No Q migration handoff

**Hold cutover.** Local candidate on `migration/cloudflare-no-q`, based on `db60008`. Runtime revision `a27fdb1`, checks and tooling `42d4cc9`. No push, deployment, paid change, DNS update, data import or old-site modification occurred. [Runbook and release settings](cloudflare.md).

## What the coordinator needs

- Use `https://noq.andrewfinke.com/` for the Games link after all three projects are approved. The old site is `https://qless.j3d1.chatgpt.site/`. Recheck the zone, existing account workloads and hostname availability before provisioning. Confirm wildcard routing and TLS at cutover. Reserve rate-limit namespace 2421.
- Establish the account-wide daily forecast, including existing Workers. The measurements below cover a local simulator. Production CPU, actual hibernation duration, rate-limit behavior across locations and shared headroom remain unverified.
- Obtain an approved dictionary and a decision on incompatible legacy games. Arrange a lossless source export, a verified write freeze, a way to offer browser recovery on the old origin and a permanent policy for existing invitation URLs. Treat any unavailable control as a stop condition.
- Schedule an authorized isolated Cloudflare rehearsal, two physical devices and separate iOS Safari and Home Screen sessions. Real delivery, iMessage previews, custom-domain HTTPS, production credentials and GitHub Actions executions remain untested. The simulator uses random `http://127.0.0.1` ports. No remote preview exists.

## Data access and rights

The Sites connector returned all nine application tables in a read-only inventory. Smaller pages recovered rows omitted by the largest page size. Unique primary-key counts agreed with reported totals. Live inventory totals are kept outside the repository. Get fresh frozen counts for the actual transfer.

No production database was downloaded to disk. The connector supports up to 25 rows per page and offsets through 10,000. It did not expose a transactionally consistent snapshot, SQLite rowids, a full database dump or a write-freeze operation. A paged JSON copy is insufficient for signoff. If the provider can only supply logical rows, agree on preserved ordering and a separate verification method before proceeding.

[Issue #18](https://github.com/atfinke/no-q/issues/18) reports the current TWL06 list. A downloadable file needs redistribution rights. No evidence of those rights was found. The live list was neither fetched nor committed. [NASPA licensing](https://www.scrabbleplayers.org/w/Licensing) is a separate route requiring terms that cover the browser and server.

The local candidate was [ESDB, pinned source and notice](https://github.com/en-wl/wordlist/blob/92f7c7b7943e0f51d29a267cb5f402d5ed78f28b/Copyright), US size 70 with the base and hacker categories, excluding abbreviations and retaining 3–12 plain lowercase letters before uppercasing and deduplicating. The source permits redistribution subject to notices, including the COCA terms. Review the complete notice and supporting documentation before accepting it. This spelling list changes game vocabulary. Exact compatibility with the existing dictionary has not been established.

The 114,643-word candidate included CRUFT and SELFIE. The generated list and server validator agreed for all entries. A real browser worker validated a legal twelve-die word missing from the sample and the bundled Worker saved it to D1. Input SHA-256 was `11224bbe5d14d5a6922fc2d4f8db666e79c457e9184f87808a6434dd1606a42a`. The served file with notice measured 1,079,542 bytes. The full Worker measured 1,354,474 bytes before compression and 352.70 KiB gzip in the dry run. Local Node took about 200 ms to look up the complete list. This benchmark cannot establish the Workers Free CPU limit of 10 ms per request. Profile actual create, solve and comparison routes before approval.

## Local evidence

| Check | Result |
| --- | --- |
| Clean install and unit suite | 141 passed. Includes migration, integrity, queue, retry, privacy, limit and release-gate checks. |
| CLI and build | Ten migrations succeeded on an empty local D1. Sample and full-list prebuilt dry runs succeeded with 36 files. Static allowlist excluded server modules. |
| Bundled Worker on workerd | Five tests passed with the sample and again with the candidate. Includes a genuine bound rate limiter that denied the 13th creation, duplicate saves, comparison access, active gestures, socket interruption, stale packets, private records, legacy seat authentication and two separate Worker revisions. |
| Upgrade and rollback | An existing frozen room resumed at version 7. A move advanced it to 8. A second Worker build read 8 and advanced to 9. Rolling back the bundle kept both positions and version 9. The frozen SQL room stayed at 7. |
| Storage | Synthetic rows in all nine tables round-tripped with row IDs and hashes. Invalid JSON, missing rows, duplicate import and schema drift failed. An ambiguous D1 delivery retried after eviction and produced one row per participant. |
| Browser | Nine Chromium tests passed. Four targeted Linux WebKit tests passed for offline retries, challenge comparisons, Together with reload, and encrypted transfer into a fresh profile. This is not physical iOS coverage. |
| Motion | 36 deterministic sequences, 3,061 frames passed automated checks, including delayed drag, interference and reconnection. These are automated regressions. Real display smoothness still needs device observation. |
| Failure gates | Local command doubles executed the workflow's fail-fast sequence. A failed check, production build, verification, dry run or migration prevented the deploy command. The production switch stays unset. |

### Two clients after quiet periods

Two isolated Chromium contexts used real WebSockets against the local bundle. After **11.5 seconds of silence** each client initiated one drag in turn. The second sender had an injected 90 ms delay. The first visible movement was the first sampled frame displaced by more than two CSS pixels. Values include automation and rendering overhead.

| Observation | Normal | Added 90 ms |
| --- | ---: | ---: |
| Local first movement | 77 ms | 59 ms |
| Remote first movement before tuning | 268 ms | 299 ms |
| Remote first movement after tuning | 127 ms | 228 ms |
| Remote moving frames sampled | 52 | 47 |
| Remote p95 moving frame gap | 18 ms | 19 ms |
| Motion frames sent | 26 | 27 |
| Shortest observed send gap | 49 ms | 49 ms |
| Idle or stationary messages | 0 | 0 |

Both receivers settled on the sender's board. The harness also checked for idle API calls. The room state test observed zero writes across 20 motion messages and one room write for a normal drop. It reconstructed locks from socket attachments. A local quiet window establishes silence and eligibility only. Verify billed sleep and wake on Cloudflare.

### Load and D1

Sixteen concurrent two-client rooms sent 192 transient movement frames, then solved. Meanwhile 64 distinct players opened, started and finished one challenge in batches of eight. The host paged through all 65 boards. A separate room admitted seven simultaneous guests, refused a ninth seat and handled three bursts of eight socket connections. There were **zero unexpected errors**.

| Local p95 | ms |
| --- | ---: |
| Join through first socket snapshot | 98 |
| Motion send through remote receive | 27 |
| Drop to acknowledgement | 41 |
| Challenge submission | 52 |
| Same-room join HTTP | 24 |
| Same-room connection through first snapshot | 20 |

D1 reported 706 reads and 867 writes including indexes and triggers, with 159,744 bytes of growth. The simulator counted 72 room state puts. Alarm writes and internal SQLite bookkeeping are additional. The earlier request returned comparison boards even when unused and measured 5,010 reads with p95 submission of 162 ms. Acknowledgement-only submit reduced reads by about 86%. Timings are single-run simulator observations. Repeat on representative networks before setting service objectives.

Query-plan tests confirm index selection for device insertion order, completed attempt records, challenge counts and completion sequence lookups. D1 serializes a database's queries. Large comparison pages and repeated deep offsets still deserve profiling with larger histories. Investigate partitioning by stable challenge and player keys if queueing dominates p95 or storage approaches 70% of 500 MB. Keep related atomic operations together. A paid plan does not remove single-object or serial-query limits.

## Shared Free budget

Use `node tools/budget.mjs docs/free-example.json`. Copy the example outside the repo and add one entry per project and other account workload. For each UTC day collect dynamic Worker requests, object calls including upgrades, reconnects and alarms, raw inbound WebSocket messages, accumulated active room seconds and separate D1 and object SQL row counts. Exclude outbound frames from request billing. Use actual billed totals directly in dashboard reconciliation to avoid applying the 20:1 factor twice. The script exits nonzero at 70% warning, 90% critical and 100% exhaustion. All thresholds are planning choices.

| Shared daily allowance | No Q example | Fraction |
| --- | ---: | ---: |
| 100,000 dynamic Workers requests | 10,000 | 10% |
| 100,000 Durable Object requests | 2,280 calls + 89,600 frames / 20 = 6,760 | 6.8% |
| 13,000 GB-s active duration | 40,800 active seconds × 0.128 = 5,222.4 GB-s | 40.2% |
| D1 5,000,000 reads and 100,000 writes | 100,000 reads and 20,000 writes | 2% and 20% |
| Object SQLite 5,000,000 reads and 100,000 writes | 10,000 reads and 10,000 writes | 0.2% and 10% |

The illustrative day repeats the 17-room scenario 20 times, assuming 120 active seconds per room, 20 moving gestures per two-client room, one solve each, one expiry alarm per room, and extra headroom for Solo, history, indexing and retries. It includes no new analytics requests. `tools/accepted.mjs` produces versioned, aggregate reconciliation counts from an authorized local snapshot only. It deduplicates shared copies and opened invitations and excludes private times. Unsaved Solo starts, abandonment and repeat play cannot be inferred from these counts.

Duration is the main shared risk. The account can sustain roughly **28.2 active room-hours per UTC day** at 128 MB. The example consumes 11.3 of those hours. At 300 active seconds per room, the same 340 rooms alone would use 13,056 GB-s. Do not assume the other games have the full daily allowance. Static asset requests are free. D1 permits ten Free databases of up to 500 MB each with 5 GB aggregate. Object SQLite permits 1 GB per object and 5 GB aggregate. Storage persists across quota resets. At 20 repetitions of the measured growth per day, a 500 MB database could fill in roughly five months, ignoring initial data, page reuse and workload changes.

Review Cloudflare Analytics daily during rollout. Watch CPU, errors, duration, reconnects, alarm retries, D1 row counts and storage. Structured application failures use route names or retry counts. Invocation logs and traces are disabled to limit sensitive data. At warning reconcile traffic with the website coordinator. At critical defer load, releases and optional reporting, preserve pending data and avoid reconnect storms. Daily quotas reset at 00:00 UTC. Keep the service on Free. If projections exceed it, reduce demand or hold launch. An upgrade needs explicit owner approval and an estimate using measured account totals. Workers Paid starts at $5 per month plus applicable overages.

[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [WebSocket hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
