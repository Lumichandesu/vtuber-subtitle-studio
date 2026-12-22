# Performance report: perf-wave-1

Measured on 2026-11-27, Windows 11, Bun, against `HEAD` (f308c98, "before") checked out in a temporary
worktree and the `perf-wave-1` working tree ("after"). Server numbers come from `scripts/bench-server.ts`
(5 cold starts, then 3 WebSocket clients idle for 15 s, then 30 subtitle round trips). Outbound HTTP is
pointed at a dead proxy during the benchmark, so translation uses the offline lexicon/cache path and no
network traffic is made.

## Results

| Metric | Before | After | Change |
|---|---|---|---|
| UI JS shipped (vite build, raw) | 455.93 kB + 66.34 kB lazy chunk = 522.27 kB | 306.71 kB | -41% |
| UI JS shipped (gzip) | 128.78 kB + 19.84 kB = 148.62 kB | 89.57 kB | -40% |
| UI modules transformed | 1923 | 1604 | -319 |
| Server startup to first `/ping` (median of 5) | 101 ms, 97 ms (two runs) | 102 ms, 88 ms (two runs) | no measurable change |
| Server idle CPU, 3 clients, 15 s | 0.21 %, 0 % | 0 %, 0.31 % | no measurable change (noise) |
| Server RSS after idle | 67-68 MB | 68-70 MB | no measurable change |
| Subtitle round trip, cached phrase (median) | 0.20 / 0.23 ms | 0.14 / 0.15 ms | small, near noise |
| Telemetry timers with N clients | N | 1 | by code |
| JSON.stringify per broadcast with N clients | N | 1 | by code |

The server was already light at idle; the real waste was in the UI bundle and in per-client work that grows
with the number of connected overlays (OBS browser sources, control panel, extra tabs).

## Changes

1. UI bundle: `src-ui/hooks/useServerSync.ts` imported `BUILT_IN_PRESETS` from `src-server/types/schema.ts`,
   which also builds TypeBox/Elysia schemas, so the browser bundle pulled in TypeBox plus a Buffer polyfill
   chunk. The presets now live in the dependency-free `src-server/types/presets.ts`; `schema.ts` re-exports
   them, so server imports are unchanged.
2. WebSocket broadcasts (`src-server/routes/websocket.route.ts`): each event payload is serialized once and
   the string is reused for every client (cached per payload object in a WeakMap).
3. Telemetry: one shared 2.5 s timer for all clients instead of one per client. This also fixes the CPU
   percentage, which with several clients only measured the time since the previous client's tick.
4. Subtitle latency path (`src-server/services/ai-translator.ts`): the fallback "force target translation"
   step awaited each target language one after another; it now runs all targets in parallel. With 2 target
   languages that need the fallback, the worst-case wait drops from the sum of two HTTP calls to the slower
   one. Not benchmarked (it needs the network); verified by code reading and the existing tests.

## Tests

`bun test`: 6 pass with `PORT=28990`. Without it, the port test fails on this machine both before and after
the change, because Windows reserves TCP 18888-18987 (`netsh interface ipv4 show excludedportrange
protocol=tcp`), which covers the default port 18890 and the whole 50-port probe range. That is an
environment issue, not a regression. `vite build` succeeds.

Reproduce: `bun scripts/bench-server.ts . 3 15` (set `BENCH_PORT` to change the port).

# Performance report: perf-wave-2

Measured on 2026-12-15, Linux, Bun 1.4.4, with `bun scripts/bench-server.ts . 3 10` (two runs each) against `main`
(12d2f14, "before") and this branch ("after"). The bench now also reads CPU and memory from `/proc` on Linux and
times opening the studio: the page and every built asset, 20 times.

| Metric | Before | After | Change |
|---|---|---|---|
| Studio fonts (3 Kanit weights) | 512.6 kB TTF | 149.9 kB WOFF2 | -71% |
| Data sent when the studio opens | 829 kB | 475 kB | -43% |
| Opening the studio again in the same window | everything again | page only; assets come from the browser cache | by `Cache-Control` |
| Server RSS after 20 studio opens | 51 MB | 49 MB | -2 MB |
| Overlay CSS that blocks the first paint | 820 kB, 924 `@font-face` rules | none | by code |
| Overlay font CSS with the default style (Prompt) | 820 kB + 6 kB | 355 kB, 394 rules | -57% |
| Server startup to first `/ping` (median of 5) | 74 / 68 ms | 73 / 68 ms | no change |
| Idle CPU, RSS, subtitle round trip | 0.3 %, 46 MB, 0.14 ms | 0.2 %, 46 MB, 0.15 ms | no change (noise) |

## Changes

1. The bundled Kanit fonts are WOFF2 instead of TTF. Same 763 glyphs and the same character map, converted with
   fontTools without subsetting (SIL OFL 1.1 allows a format conversion).
2. The server streams files with `Bun.file` instead of reading each into memory, marks the content-hashed files
   under `/assets/` as `immutable` for a year, and marks the page and the overlay `no-cache` so a new build is
   picked up at once. A folder under `/assets/` now answers 404 instead of an error.
3. The OBS overlay no longer starts with one render-blocking stylesheet for nine Google Fonts families. It loads
   Prompt (the default) and M PLUS Rounded 1c (the Japanese fallback in its font stack) from script, which does
   not hold up rendering, and the chosen font as before.

`bun test`: 31 pass (3 new in `tests/static.test.ts`, which fail on `main`). `bun run typecheck` and
`bun run build:ui` pass.

# Performance report: perf-wave-3

Measured on 2026-12-15, Linux, Bun 1.4.4, with `bun scripts/bench-ui-render.tsx` (react-dom/server render time as a
proxy for the work React does per update).

| Metric | Before | After |
|---|---|---|
| What re-renders on each mic frame while recording | the whole studio (App and every panel) | the level meter only |
| Render work per mic frame | 1.4–2.0 ms (full studio) | 0.02 ms (meter) |
| Render work per second at 60 fps | about 85–120 ms of one core | about 1.2 ms |
| Talking badge on/off | re-rendered the whole studio | re-renders the meter only |

## Changes

1. The mic level, read every animation frame, lived in App state, so the whole studio re-rendered 60 times a second
   while recording (144 on a 144 Hz screen), during a stream when OBS and the game need the CPU. The level and
   the talking flag now live in a small store (`src-ui/hooks/levelStore.ts`) that only the meter subscribes to,
   through `useSyncExternalStore`, and it is told only when the shown whole percent or the badge changes. Speech
   detection still reads the exact level every frame.

`bun test`: 34 pass (3 new in `tests/level-store.test.ts`). `bun run typecheck` and `bun run build:ui` pass.

# Performance report: perf-wave-4

Measured on 2026-12-15, Linux, Bun 1.4.4, with `bun scripts/bench-translation-cache.ts` (100,000 phrases).

| Metric | Before | After |
|---|---|---|
| A phrase translated in an earlier run | asked the translation service again | read from disk in 0.04 ms |
| Translations kept after a restart | none | up to 256 MB (about 480,000 phrases) |
| Memory the translation cache can grow to | about 78 MB (200,000 phrases) | about 10 MB (20,000 phrases; the rest stay on disk) |
| Cache order | oldest added was dropped, even if used a moment ago | phrases used longest ago are dropped |
| Changing the target languages | every language asked again | languages already known are reused |
| Offline stand-in answers | kept as the translation for the rest of the run | not kept |
| Saving | n/a | queued in 0.4 us; written in one batch a second later |

## Changes

1. New `src-server/services/translation-cache.ts`: translations in SQLite (`bun:sqlite`) next to the settings file,
   capped at 256 MB (`VSS_CACHE_MB`, `VSS_CACHE_PATH`). Entries are queued and written in one transaction a second
   later, so a caption never waits for a save. Over the cap, the entries used longest ago are dropped and the
   space is handed back to the disk. Any disk error turns the cache off for the rest of the run.
2. The memory cache is now least-recently-used and capped at 20,000 phrases; a disk hit is moved into it.
3. The per-language entries the built-in engine looked for were never written, so they never hit. They are
   written now, so adding a target language reuses the others.
4. When the translation service could not be reached, the offline stand-in (often the untranslated text) was kept
   in the cache. A result that used one is no longer kept, so the next try asks again.

`bun test`: 40 pass (6 new in `tests/translation-cache.test.ts`). `bun run typecheck` and `bun run build:ui` pass.

# Performance report: perf-wave-5 (what runs when, what stays where)

Measured on 2026-12-15, Linux, Bun 1.4.4, with `bun scripts/bench-translation-cache.ts` (100,000 phrases),
`bun scripts/bench-server.ts` and `bun run build:ui`.

| Metric | Before | After |
|---|---|---|
| Reading a phrase from the disk cache | 41 us (each hit also wrote to disk) | 5.5 us (a hit writes nothing; uses are saved with the next batch) |
| Longest single save while captions run | the whole queued batch at once (34,000 phrases: about 120 to 190 ms) | at most 2,000 phrases per step (about 5 ms), the rest on later ticks |
| Opening a cache that is over its cap | about 100 ms of trimming before the server could answer | 1 ms; the trim runs 15 s after start |
| Network warm-up | 4 requests (3 to the same Google host, 1 to a service the app never uses) sent while the server was still starting | 1 request to the Google host, plus the AI service only when one is set up, sent after the server answers |
| First screen script | 293.4 kB (89.2 kB gzip) | 285.6 kB (88.1 kB gzip); the OBS and glossary dialogs load when first opened |
| Server start (empty cache) | about 70 ms | about 65 ms |

## What stays in RAM and what goes to disk

- RAM: the offline phrase list, the last 20,000 translations in use, settings and recent subtitles. These are read on every caption.
- Disk: every translation kept across restarts (SQLite, up to 256 MB) and the settings file. New entries and uses are
  queued in RAM and written in batches, never during a caption.

## What runs first and what runs later

1. First: settings, the disk cache file (1 ms to open), routes, then the server starts answering.
2. Right after: one request to open the connection to the translation service the settings use.
3. 15 s later: the size check that drops the translations used longest ago.
4. Only when opened: the OBS setup and glossary dialogs.

## Fix found on the way

The glossary dialog copied the glossary when the page first loaded, before the saved list had arrived from the server.
Opening it showed an empty list, and adding a word saved a glossary with only that word, so earlier entries were lost.
The dialog now reads the current list.

# Performance report: 1.0.6 (from speaking to the subtitle on screen)

Measured on 2026-12-22 on GitHub's Windows Server 2025 runner with Chrome 159, using `bun scripts/e2e/latency.ts`.
A recording is played into Chrome as the microphone (three Japanese sentences, four English ones). Speech start and
end come from the microphone's signal, "on screen" from the overlay page in the frame after its text changed, all with
one clock. "Before" is 1.0.5 with the same recording. It listened to the system's default mic only, which the test PC
does not have, so the test handed it the recording's track; that can only help it. One run each, so read these as sizes,
not exact values.

| Median, Japanese and English | 1.0.5 | 1.0.6 |
|---|---|---|
| First word on screen after you start to speak | 0.59 s, 0.38 s | 0.51 s, 0.28 s |
| Whole sentence with both translations after you stop | 1.23 s, 1.09 s | 0.22 s, 0.07 s |
| Slowest sentence of the seven | 2.2 s | 0.23 s |
| Sentences that ended up whole in one subtitle | 3 of 7 (others were split or lost their last word) | 7 of 7 |
| Translation of one sentence (browser's own translator) | asked an undocumented Google address | 5 to 35 ms on this PC |

Thai was measured on 1.0.6 only (three sentences, Windows' own Thai voice): first word after 0.52 s, translation into
Japanese and English 0.10 s after the end of speech.

With the studio minimised, 1.0.6 gives the same times (first word 0.50 s, translation 0.10 s, three sentences).

## Where the time goes

- The first word (about 0.3 to 0.5 s) is the browser's speech recognition, which works on Google's servers. The app adds
  about 5 to 30 ms after it. Nothing in this app can make that part faster, and a slow connection makes it longer.
- With your own key, the translation takes as long as the service needs. It is measured and shown when the key is tested.
  Not measured here, since it needs a real key.

## What changed

1. The spoken line goes on screen as soon as the browser hears it; the translation joins it. Before, the line waited for
   its translation.
2. One recogniser listens without a break. Two that took turns lost words at each change.
3. Translation runs in the browser on this PC. At most one translation of an unfinished line is under way, and an answer
   to older words never replaces a newer one.
4. The overlay fades out but no longer fades in, and changes its lines in place.
5. Timers run in a worker, so a minimised studio keeps its pace.

The figures the studio used to show (under 40 ms, under 30 ms, GPU, video memory) were not measured and are gone. It now
shows the measured time of the latest line.
