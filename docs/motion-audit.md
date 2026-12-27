# Q-Less motion audit

[Issue 16](https://github.com/atfinke/qless/issues/16) covers animation quality across Solo, Together and challenges. The baseline for this review was the local issue-fix build based on `d9b9169`, including the earlier challenge restore fix. The updated build adds the motion changes below. No production rooms, saves or services were used.

## Current regression run

The simplified interface passed the controlled checks across 36 sequences and 3,061 frames. The earlier Help panel and its 70-frame sequence have been removed. In the current challenge sequence, tapping History opens Challenges and tapping the row opens the comparison. The measurements and paired archive below describe the earlier motion review.

Closing History partway through opening exposed a one-frame flash on one repeat. In frame 35 the panel opacity jumped from 0.167 to 1 just before dismissal. The reversed entrance now holds its transparent starting frame until the close callback runs. Three repeat captures and a fresh full run passed a new check that opacity never rises during dismissal.

## How to view the evidence

The local review bundle contains 37 sequences, 3,131 consecutive frames per build and 6,262 PNGs in total. Extract the bundle and open `index.html` to choose a scene. Use the arrow keys to move one frame at a time. Select **Open PNG** for a full-resolution image. The directories `pre` and `post` contain frame numbers starting at zero and a `frames.json` log for each sequence. The paired images follow the same scripted actions. A server response can land on different frames.

- **comparison.mp4** shows 14 side-by-side excerpts at quarter speed, including close-ups of the problems.
- **before.mp4** and **after.mp4** each contain every captured frame in viewer order. They play at 60 fps. The two 120 Hz sequences play at half speed so that both frames per 60th of a second are retained.
- **Trace files** are separate real-time runs. Import the compressed trace JSON into Chromium DevTools Performance. The corresponding metrics JSON files contain the animation frame timestamps and event counts.

## What changed

| Area | Evidence in the captures | Change |
|---|---|---|
| Reroll and zoom | In `roll`, frames 3–8 had no dots in the upper-right sample area. The shrunken grid exposed empty edges. | Redraw the full dot field during the 320 ms camera move and stop the redraw on interruption. The same patch retained dots on every checked frame. |
| Solved board | When the result appeared, two layers dimmed the table at once. The mean green channel over the Solo tab fell from 134 to 83 in one frame. The updated handoff measured 134 to 134. | Hand the existing dim level to the dialog backdrop, then fade to the final shade. Hide the live dice while the solved board is displayed, including when motion is reduced. |
| Toolbar and tabs | Dismissing Share moved the surrounding controls in one paint. Play mode, history tabs and clock states changed color abruptly. | Contract the toolbar over 180 ms and ease color changes. Reduced motion keeps immediate changes. |
| Dialogs | Help appeared abruptly. Word Check, room settings and History disappeared at full opacity. Starting a challenge or completing a slow resume removed the dialog all at once. | Coordinate entry and exit with the backdrop, reverse interrupted entrances and ignore duplicate close requests. Help expands to fit its contents. The saved board mounts in place beneath the departing dialog. |
| Board comparison | Switching between a wide comparison and its detail view replaced the grid at full contrast during the resize. | Ease the content opacity from 45% to full during large width changes. Both views retain visible content through the transition. |
| Board editor | Drop, rotation, undo, keyboard moves and cancellation jumped between cells. During review a second grab could also finish a pending move under the finger. | Match tiles in stable order, including repeated letters. Animate from their measured screen positions for 175 ms. Pause a slide on contact, then resume on tap or drag from the current position. |
| Reduced motion | The old result showed the original dice behind the solution. Turning on reduced motion mid-celebration left confetti running through frame 34. | Suppress duplicate dice, stop live confetti, finish active transitions and settle the camera and landing springs. In `preference` the change was requested at frame 12 and the confetti was gone by frame 13. |

## Sequence inventory

Each row lists the captured scene names. Review used consecutive frame sheets in time order, full-size PNGs and crops around suspect transitions, together with position, face, opacity and animation logs. The regression checks cover specific properties of those captures. They cannot establish perceived smoothness.

| Scenes | Actions and observations |
|---|---|
| `touch`, `bounds` | Pick up the loose E, overlap a tile, release, regrab, cancel, then drag to the edge and use a keyboard nudge. Checked stacking, tilt, landing, edge limits, zoom and recentering. |
| `desktop`, `roll120` | At 120 virtual Hz, follow a curved mouse drag, release and flip with stagger, rebound and roll icon turn. Inspected both faces during rotation. The app uses the native local cursor and a spring on the carried die. The OS cursor is outside the captured page. |
| `roll`, `resize` | Reroll from a zoomed board at 60 virtual Hz and rotate the viewport mid-toss. Matched the visible letter and position at roll start because the game reassigns die IDs. The largest measured first-frame difference was under 0.02 CSS px. No blank face or persistent duplicate was apparent in the reviewed flips. |
| `win`, `badge`, `wide`, `return` | Move the last E to solve SKATE and SNOWBALL. Follow the timer, table dimming, board flight, definition reveal, delayed best-time badge, confetti and Keep Playing. Repeat in a short landscape viewport. |
| `share`, `invite`, `clock` | Preview the PNG, toggle time twice, return, open and reverse the invitation panel, change timer visibility and watch the toolbar contract on a new roll. |
| `words`, `help`, `history` | Follow Word Check errors and delayed definitions, panel height, dismissal, help details, activity settings, game detail, Back, Records and Games. |
| `editor`, `manual`, `regrab` | Add Board, manual entry, back navigation, drag, drop, rotation, undo, Shift+Arrow, grab a moving tile, cancel and move it again. |
| `interrupt`, `reduced`, `preference` | Change motion preference mid-roll, reverse a partially open History panel, solve and reroll with reduced motion, then enable it during confetti. The reduced sequence has no running animations or confetti. |
| `join`, `instant`, `resume` | Enter a name, toggle time, start the challenge and resume a saved asymmetric board with reversed serialized order. Direct links with an immediate or 600 ms delayed start produced 12 stationary dice once mounted. The separate browser suite also measured a 600 ms resume via History, a long press and a follow-up drag. |
| `unread`, `alerts`, `compare` | Follow the alert, jump to unread boards, check sticky captions and highlights, hover, open detail, go back and switch between Games and Challenges. Covered phone and desktop comparison layouts. |
| `room`, `modes` | Create, name and close the room, leave Together, return to Solo, reopen settings and dismiss. Inspected the board and selected mode during the change. |
| `duo`, `duo-peer`, `idle` | Drag different dice concurrently from desktop and touch. Add 85 ms of request delay on one client. Compare local die response with interpolated remote movement, ownership rings, the pointer, label fade and exit. |
| `sync`, `sync-peer`, `race`, `race-peer` | Abort room requests, move a die on the other client, reconnect, apply the correction and reroll. Compete for one die with 110 ms request delay on the touch client. Both clients agreed on the final labels and positions after synchronization and contention. |

## Real-time performance

Three pairs of approximately 6.4-second headless Chromium traces covered a win, confetti, return, History, Records, dismissal and three rolls at 900 × 640. Across all six runs the median animation frame interval was 16.7 ms and the 95th percentile was 16.8 ms. The largest observed gap was 33.4 ms. Each cell below lists runs 1, 2 and 3 in order.

| Measurement | Before | After |
|---|---|---|
| Animation frame callbacks sampled | 384, 384, 385 | 381, 385, 384 |
| Intervals over 25 ms | 2, 1, 0 | 4, 1, 1 |
| Chromium DroppedFrame events | 10, 5, 6 | 9, 5, 11 |
| Maximum Layout event in ms | 6.30, 10.11, 6.70 | 8.02, 10.94, 10.02 |
| Maximum UpdateLayoutTree event in ms | 8.36, 7.97, 2.94 | 4.31, 5.70, 4.95 |
| Maximum Paint event in ms | 0.93, 2.10, 1.43 | 1.18, 2.89, 0.92 |
| Maximum FireAnimationFrame event in ms | 12.44, 9.10, 10.36 | 12.80, 10.70, 13.55 |

Both builds had occasional long intervals. The updated runs had six intervals over 25 ms across the three traces, compared with three in the baseline. The worst layout events occurred around the solved panel and Records. Chromium compositor events and page callback intervals measure different things. These short traces do not establish a performance gain or a reliable native frame rate. Inspect the solved panel and Records first on high-refresh hardware.

## Repeat locally

Use Node 24 from the project root. The frame recorder requires Playwright's Chromium headless shell with BeginFrame support. The system Chromium used for ordinary integration tests may lack this capability.

```sh
npm ci
npx playwright install chromium --only-shell
npm test
npm run test:browser
npm run test:motion
npm run trace:motion
```

The recorder writes to `.qa/motion` by default. Set `FRAMES` to an empty output directory to keep another run. For one group use `node tools/audit-motion.cjs solo` after building. The groups are `solo`, `fast`, `solve`, `panels`, `challenge`, `together`, `edges`, `manual` and `interruptions`. Run `node tools/check-motion.cjs path/to/capture` on the full updated capture. To record a baseline with the same harness, set `GAME` to a separately built source tree and use a different `FRAMES` directory. The trace command accepts an output prefix via `node tools/trace-motion.cjs path/to/prefix`.

### Limits

The stepped runs use controlled Chromium frame times, scripted input, touch emulation and a local in-memory preview. These timings allow every rendered step to be inspected, including two synthetic 120 Hz scenes. The trace runs use the normal browser clock. Definitions use test responses. For the timed share preview only, the same canvas is encoded synchronously because the virtual clock can starve Chromium's idle PNG encoder. The normal browser suite separately exercises native PNG creation with a mocked share sheet.

Physical iPhone Safari, installed web app behavior, a real 120 Hz display, the system cursor, native camera and share sheets, and actual wireless conditions still need device checks. On two physical devices repeat the direct and History resume, invitation, simultaneous grabs, interruption, rotation and reduced-motion cases. Record native screen video and frame timing, and keep the local device cursor separate from the interpolated peer overlay.
