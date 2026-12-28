# No Q

[Play No Q](https://noq.andrewfinke.com/)

A web game with Solo, shared boards, challenge links and personal history.

No Q runs on Cloudflare Workers with D1 and SQLite-backed Durable Objects. See the [release guide](docs/cloudflare.md) and [test results and shared Free budget](docs/cloudflare-results.md).

## Run locally

Requires Node.js 24 or newer. Local play and tests run without service credentials.

```sh
npm ci --ignore-scripts
npm test
npm run dev
```

Open http://127.0.0.1:4173. The server listens on loopback by default. Set `QLESS_HOST` explicitly to test from another device on a trusted network. The preview server saves games and rooms to `no-q.local.sqlite` in the repo root. Set `QLESS_DB` to another filename or `:memory:` for a disposable database. Tests use isolated databases.

The browser and server use the same [114,643-word American ESDB list](dictionary/README.md). Copyright 2000-2026 by Kevin Atkinson. The [permission and COCA notices](docs/ESDB-NOTICE.txt) ship with the list and are also served at `/wordlist-notice.txt`. The 32-word example is available for local fixtures via `QLESS_WORDLIST=examples/wordlist.txt npm run dev`. Production rejects local overrides.

### Production build

Set `QLESS_DATABASE_ID` to the UUID of the existing `no-q` D1 database and run `npm run build:production`. This builds and verifies the Worker and Static Assets without deploying. Follow the [release guide](docs/cloudflare.md#production-build-and-d1-setup) for production. Local checks use disposable state and require no production configuration.

### Browser and Worker tests

After installing dependencies, run `npx playwright install chromium` and `npm run test:browser`. An existing Chromium binary can be selected with `CHROMIUM=/path/to/chromium`. The suite uses a disposable local database, blocks real definition requests and saves screenshots under `.qa/`. Run `npm run test:edge` for the bundled Worker and `npm run test:realtime` for two browser contexts on local workerd.

For the [frame-by-frame motion audit](docs/motion-audit.md), use Playwright's Chromium headless shell. `npm run test:motion` saves consecutive frames and checks for visual regressions. `npm run trace:motion` records a separate real-time performance trace.

## Checking, saving and sharing

- While playing, press **D** for Word Check or **H** for Game History. Press the same key again to close that view. The shortcuts pause during text entry, other dialogs and dice movement.
- Word Check groups two-letter runs under **Too short**, then shows invalid words before valid definitions. Repeated spellings include their directions. Each two-letter sequence still invalidates a layout.
- After the dice settle, the browser preloads Wiktionary definitions for distinct accepted words from [Free Dictionary API](https://dictionaryapi.dev/), even before you open Word Check. Requests omit credentials and referrers and contain only the word. No key is required. Word Check and results share an in-memory cache. Offline, failed, or missing entries leave the local verdict unchanged. A definition may fall back to an explicitly verified base form after an exact provider miss (currently CHROMES → CHROME), labeled “Form of” rather than inferred grammar. No automatic stemming is used. Definitions may be shortened, link to their sources and are licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- Each new solution in Solo or Together opens a summary unless you are already playing again or using a dialog. The finish time is recorded immediately. After a short pause the board dims. The panel, timer color and Share button animate together, then confetti plays over the miniature board. Reduced motion skips both animations. **Keep Playing** returns to the board. **Share Image** previews that exact solution, even if another player has since moved a die.
- **Challenge** on a result or saved game lets you copy or share a private link with an opaque code. Anyone with the link can play the same roll on a separate board. The server stores the creator’s solution, display name and time if shown. The preview shows the No Q logo and “Challenge”. The title can show your display name to anyone with the link, including preview services. The letters stay private until play starts. Opening the invitation shows the host’s name and optional time. A slow response shows a single loading line. The first accepted solve unlocks comparisons of names, boards, words and times. Further solves leave that first board in place. On a later layout, **Compare** labels it **Your Submitted Board**. For friendly play, the browser saves the winning move’s time with its board so retrying a submission does not add time. The server bounds that timestamp to the attempt window. Reopen the link in the same browser to compare again. **Exit Challenge** restores Solo.
- **Game History → Challenges** keeps invitations created or opened in this browser separate from personal games. Unsolved rows never include words, tiles or thumbnails. A dot on Challenges signals unread boards, including those on older pages. Opening or pausing on an individual board clears its dot. Scrolling past a board leaves it marked new. Choose **Compare** for a scrollable view of everyone’s solutions, with your own first. Your reading position is saved per challenge. Use **New** to jump to unseen results. Tap any board to inspect its words, then a word or its definition to highlight the letters. Only players who finish and the creator can see the boards. Tap the heart in the bottom-left corner of someone else’s board to like it, or tap it again to remove your like. Compare displays the count and your own heart state, never who liked a board. Attribution remains private on the server. Each completed browser profile can like a board once. Likes are not scores or new-board notifications. Sharing a solve time is optional. This browser remembers your challenge name and time sharing choice separately from Together and the game clock. Changing either option creates a separate invitation when you share again.
- A dot on **Game History** signals new results on challenges you created or completed. Opening History goes straight to Challenges with the latest result first. The dot clears after you view all new boards. The app checks on launch, returning to the foreground, reconnecting and periodic user activity.
- Open **Game History** from the toolbar to browse solved games and step through distinct solutions without changing your board. The timer stops on the first solution. Later layouts have their own completion dates and no separate time.
- Each browser uses a random key stored in local storage to access its history on this server. Clearing site data or switching browser profiles loses access. A display name cannot recover history. Together saves a copy for each connected participant at the time of the solve, including their display names. Leaving or expiring a room does not remove saved games.
- Failed Solo saves queue locally when storage permits and retry on reconnect, reload or opening history. Games and Records include locally saved wins during retries. A warning appears if both browser storage and the server fail.
- Use **Share Image** on a solved board or in history to preview a PNG. Include time follows the timer preference by default and can be changed per image. Share the PNG as a single file or use Save Image. Share a challenge link separately. Images are rendered locally and omit room links and player names. Production images link to `https://noq.andrewfinke.com/`. A local build can set `QLESS_HOME` to a different HTTPS origin.

Together links can show the sender’s display name in the preview while that player is in the room. A missing name, a player who left or an expired room gets a generic invitation. Names and seat tokens stay out of the URL.

## Records and physical boards

**Game History → Records** counts a game once, even with multiple layouts. Longest word and fewest words include physical games. Two-word games count once per roll, even with several qualifying layouts. Both directions count at crossings, including repeated words. Only the first timed Solo solve on a roll can set a Solo speed record. Your accepted challenge attempts count toward personal word and layout records. Shared challenge times have a separate speed record. Hiding the timer hides both speed records. Sharing a saved board does not count it twice. Together results remain in Games and are excluded from Records.

**Real Dice** identifies an imported board in Games. Only shared durations appear, and only with the clock on. A digital guest can share a solve time for a challenge from a physical board.

Tap a record to see the board and share its image or issue a challenge. Ties open in chronological order. The first Solo game sets a baseline. The solved panel shows one highlight, prioritizing a two-word solve, then longest word, fewest words and fastest solve. All qualifying records count.

**Game History → camera** opens Add Board. Photograph a single complete layout from above, choose an image, or enter the letters manually. Fill the frame with all 12 dice, in even light, with letters facing the same way. The reader works best on a plain background. It corrects for rotation and mild perspective. Glare, strong shadows, unfamiliar typefaces, widely spaced dice and steep angles can cause mistakes.

- The reader estimates row and column spacing separately and checks the face color around each letter to filter out shadows and side markings. When a letter is ambiguous, it checks close visual matches against the word list, crossings and the faces of all 12 dice.
- Use the photo button to compare the detected layout with the original. Amber highlights mark weak or disputed readings. Check those dice and replace any question marks. Rotate the grid or drag a die to move it. Dropping onto another die swaps them.
- Tap a cell and type to add or replace a letter. The arrow key on the onscreen keyboard switches between across and down. Delete removes a die. A hardware keyboard also supports arrow navigation and Shift + Arrow to move a die.
- **Save Board** requires 12 separate cells, a possible roll, connected words of three or more letters, and a dictionary match for every word. The server checks again. Closing before saving leaves the current game alone.
- The browser reads the photo locally in a worker. There is no external recognition API or fee. Only the confirmed layout and game data are sent to the history service. The photo and its metadata are never uploaded or saved by the game. Creating a challenge is a separate action.

## Private statistics

The [operator report](tools/stats.mjs) runs locally using an authorized D1 query function. It is outside the deployed files. There is no public reporting endpoint. See [how play is measured](docs/cloudflare.md#play-statistics) for counts, storage and limitations.

## Layout

- `dist/index.html`: responsive board, word-check UI, and multiplayer client.
- `dist/rules.mjs`: shared crossword validation.
- `dist/panel.mjs`: shared dialog resizing with reduced-motion support.
- `dist/history.mjs`, `dist/history.css` and `dist/records.mjs`: private history, pending saves, personal records and saved games.
- `dist/dice.mjs` and `dist/editor.mjs`: die matching and grid corrections.
- `dist/import.mjs`, `dist/photo-worker.mjs`, `dist/photo-reader.mjs` and `dist/photo-resolver.mjs` handle photo selection, local recognition, ambiguity checks and manual entry.
- `dist/share.mjs`: board drawing, PNG export and file sharing.
- `dist/challenge.mjs`: invitations, recent challenges, independent rolls and submissions.
- `dist/comparison.mjs`: challenge boards, private reactions and word inspection.
- `dist/word-worker.mjs`: browser dictionary checks off the UI thread.
- `dist/definitions.mjs`: optional definition lookup and in-memory cache.
- `worker/discovery.mjs` generates the public metadata and private invitation previews. Run `node tools/render-images.cjs` with the browser dependencies to rebuild the checked-in artwork.
- `worker/index.mjs` and `worker/handler.mjs` implement the Cloudflare entry point, room object and request routing.
- `worker/room.mjs` and `dist/room-link.mjs` manage room state and WebSockets.
- `worker/api.mjs` serves history, records and challenges from D1.
- `drizzle/0000_no_q.sql` initializes the empty history and challenge database. Ordered additive migrations extend the database. Room state stays in Durable Objects.
- `npm run build` generates the configuration, dictionary and public files for the Node preview and Worker. `npm run build:edge` bundles the Worker and its Static Assets for local checks.

This is an independent browser implementation.
