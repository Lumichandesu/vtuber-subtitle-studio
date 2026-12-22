# VTuber Subtitle Studio: live subtitles and translation for OBS

<p align="center">
  <img src="Home.png" alt="VTuber Subtitle Studio: the stream picture with live subtitles on the left, languages and translator on the right" width="100%">
</p>

VTuber Subtitle Studio turns your microphone into live subtitles on stream. It listens to what you say, writes it out, translates it, and shows both in OBS Studio through a transparent browser source. It was made for VTubers and streamers who talk in Thai, Japanese or English and want viewers in the other languages to follow along.

It runs on your own Windows PC and only listens on `127.0.0.1`, so nothing is exposed to your network.

## What it does

- Speech to text from the microphone you pick, in Thai, Japanese or English.
- Live translation between those three languages, with no key and no cost, by the translator built into Google Chrome. The text stays on your PC.
- Your own key for Google Gemini, Google Cloud Translation or OpenAI (Pro), tested before it is saved.
- One button that adds the subtitles to OBS. Dragging a label into OBS or pasting an address works too.
- Subtitle styling: font, size, colour, outline and glow. The picture in the studio is the real subtitle page, so OBS shows the same.
- A guide on the first start and a manual inside the program, in Thai, Japanese and English.

## What you need

- 64-bit Windows 10 or 11 and OBS Studio.
- Google Chrome 138 or later for the free translator. With only Microsoft Edge the program runs, but Edge has that translator on some PCs only.
- An internet connection: the browser's own speech recognition works online.

## Free and Pro editions

This repository is the free Community Edition under the MIT licence. It has live subtitles, translation into one language, every style setting, the OBS button and the manual.

The [Pro edition on Gumroad](https://lumichandesu.gumroad.com/l/VTuber-Subtitle-Studio) adds:

- translation into two languages at once (for example Thai to Japanese and English),
- your own Gemini, Google Cloud or OpenAI key,
- export of the whole stream as `.srt` or `.vtt` subtitles for VODs and clips,
- a term dictionary for names and slang,
- one-press phrases with ready-made translations,
- studio sound: rumble removed and the level evened out before recognition.

## Where your data goes

- Your voice goes from the browser to its maker's speech service (Google for Chrome, Microsoft for Edge).
- The text to translate stays on your PC with the built-in translator. With your own key it goes to the service you picked.
- Keys are kept in Windows Credential Manager. They are never written to the settings, the log or anything the OBS overlay receives.
- Settings and past translations are in `%LOCALAPPDATA%\VTuber Subtitle Studio`. There are no usage statistics.

## Run it from source

You need [Bun](https://bun.sh) 1.3 or newer.

```bash
git clone https://github.com/Lumichandesu/vtuber-subtitle-studio.git
cd vtuber-subtitle-studio
bun install
VITE_APP_EDITION=free bun run build:ui
bun run start
```

Open the address it prints (`http://127.0.0.1:18890` unless that port is taken) in Chrome. In OBS, press the button in the studio, or add a Browser Source with the same address and `/overlay` at the end, 1920 by 1080.

## Build the Windows program

```bash
bun run package --edition free
```

This makes the program folder in `dist/windows-free` and an installer in `release/build`. It works on Windows and on Linux. Besides Bun it needs [NSIS](https://nsis.sourceforge.io) for the installer, and on Linux the `mono-devel` package for the launcher. The installer is not signed, so Windows SmartScreen asks before it runs.

## Tests

- `bun test` and `bun run typecheck`: run on every pull request.
- `bun scripts/e2e/tour.ts`: goes through the studio in Chrome, with `--obs` in a real OBS as well.
- `bun scripts/e2e/installer.ts`: installs, runs, updates and removes the program.
- `bun scripts/e2e/latency.ts`: measures the time from speaking to the subtitle on screen. Results are in [PERF-REPORT.md](PERF-REPORT.md).

## Settings for special cases

| Variable | What it does |
|---|---|
| `PORT` | The first port to try. By default the port of last time, then 18890 and up. |
| `VSS_CONFIG_PATH` | Keeps the settings file (and what lies beside it) somewhere else. |
| `VSS_KEY_FILE` | Keeps API keys in this file instead of Windows Credential Manager. |
| `VSS_CACHE_PATH`, `VSS_CACHE_MB` | Where past translations are kept and how much space they may take (256 MB; `0` turns it off). |
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_TRANSLATE_API_KEY` | Used when no key is saved for that service. |

## Built with

Bun, Elysia, React 19, Vite and Tailwind CSS. The launcher is C# for the .NET Framework that comes with Windows.

## Licence

MIT. See [LICENSE](LICENSE).
