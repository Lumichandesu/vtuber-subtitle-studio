<p align="center"><img src="public/app-icon.svg" alt="" width="96"></p>

# VTuber Subtitle Studio: live subtitles and translation for OBS

<p align="center">
  <img src="Home.png" alt="VTuber Subtitle Studio: the stream picture with live subtitles on the left, languages and translator on the right" width="100%">
</p>

VTuber Subtitle Studio turns your microphone into live subtitles on stream. It listens to what you say, writes it out, translates it, and shows both in OBS Studio through a transparent browser source. It was made for VTubers and streamers who talk in Thai, Japanese or English and want viewers in the other languages to follow along.

It runs on your own Windows PC and only listens on `127.0.0.1`, so nothing is exposed to your network. The program itself is one small file written in Rust; the installer is under 5 MB.

## What it does

- Speech to text from the microphone you pick, in Thai, Japanese or English.
- Live translation between those three languages, with no key and no cost, by the translator built into Google Chrome. The text stays on your PC.
- Your own key for Google Gemini, Google Cloud Translation or OpenAI (Pro), tested before it is saved.
- One button that adds the subtitles to OBS. Dragging a label into OBS or pasting an address works too.
- Subtitle styling: font, size, colour, outline, glow and place on the screen. The picture in the studio is the real subtitle page, so OBS shows the same.
- Keys of your choice that work while the game is in front: one for the mic, one that takes the subtitles off the screen.
- Words that never go on screen, such as your real name. They turn into `***` in the subtitles, the translations and the subtitle file.
- Made to survive a stream: if the browser page crashes or hangs, the program opens it again behind the game, and no line is lost. A mic that was unplugged comes back on when it is plugged in.
- A guide on the first start, and a manual inside the program with numbered pictures of what to press, in Thai, Japanese and English.

## What you need

- 64-bit Windows 10 or 11 and OBS Studio.
- Google Chrome 138 or later for the free translator. With only Microsoft Edge the program runs, but Edge has that translator on some PCs only.
- An internet connection: the browser's own speech recognition works online.

## On a slow PC

It was made to run beside a game and OBS. Measured on a Windows PC with everything counted, the browser included: about 240 MB of memory while you talk with two translations, 155 MB with one (into or from English), and about 8 % of one processor core. The program's own part is under 2 MB. The rest is Chrome, whose speech recognition and translator do the actual work, so that part cannot be made smaller.

Minimise the window while you play: it stops drawing and keeps listening. With the mic off it uses almost no processor time. Details are in [PERF-REPORT.md](PERF-REPORT.md).

## Free and Pro editions

The free Community Edition has live subtitles, translation into one language, every style setting, the OBS button and the manual.

The ready-made [Pro edition on Gumroad](https://lumichandesu.gumroad.com/l/VTuber-Subtitle-Studio) adds:

- translation into two languages at once (for example Thai to Japanese and English),
- your own Gemini, Google Cloud or OpenAI key,
- export of the whole stream as `.srt` or `.vtt` subtitles for VODs and clips,
- a term dictionary for names and slang,
- one-press phrases, ready-made or your own,
- studio sound: rumble removed and the level evened out before recognition.

## Installing it

Open the installer and press through it. It needs no administrator password.

Windows may say "Windows protected your PC". It says so for programs it does not know yet, and this installer has no digital signature, which needs a paid certificate. It does not mean that a virus was found. If you got the file from the store page above, press **More info**, then **Run anyway**.

To check that the file is the one that was published, run this in the download folder and compare the result with the SHA-256 on the download page:

```powershell
Get-FileHash .\VTuber-Subtitle-Studio-Setup.exe
```

## Where your data goes

- Your voice goes from the browser to its maker's speech service (Google for Chrome, Microsoft for Edge).
- The text to translate stays on your PC with the built-in translator. With your own key it goes to the service you picked.
- Keys are kept in Windows Credential Manager. They are never written to the settings, the log or anything the OBS overlay receives.
- Settings, past translations and the subtitles of your last two streams are in `%LOCALAPPDATA%\VTuber Subtitle Studio`. There are no usage statistics.

## Run it from source

You need [Rust](https://rustup.rs) for the program and [Bun](https://bun.sh) 1.3 or newer for its pages. On Linux the program needs the OpenSSL headers (`libssl-dev`).

```bash
git clone https://github.com/Lumichandesu/vtuber-subtitle-studio.git
cd vtuber-subtitle-studio
bun install
VITE_APP_EDITION=free bun run build:ui
bun run dev
```

Open the address it prints (`http://127.0.0.1:18890` unless that port is taken) in Chrome. In OBS, press the button in the studio, or add a Browser Source with the same address and `/overlay` at the end, 1920 by 1080.

## Build the Windows program

```bash
bun run package --edition free
```

This makes the program folder in `dist/windows-free` and an installer in `release/build`. It works on Windows and on Linux. Besides Rust and Bun it needs [NSIS](https://nsis.sourceforge.io) for the installer, and on Linux the `gcc-mingw-w64-x86-64` package and `rustup target add x86_64-pc-windows-gnu`. Next to the installer it writes the SHA-256 of the file, for the download page.

## Tests

- `bun run test` (the program's own tests in Rust, then those of its pages) and `bun run typecheck`: run on every pull request.
- `bun scripts/e2e/tour.ts`: goes through the studio in Chrome, with `--obs` in a real OBS as well.
- `bun scripts/e2e/installer.ts`: installs, runs, updates and removes the program.
- `bun scripts/e2e/latency.ts`: measures the time from speaking to the subtitle on screen. Results are in [PERF-REPORT.md](PERF-REPORT.md).
- `bun scripts/e2e/load.ts`: measures the processor and memory the program, its browser and its page in OBS take.
- `bun scripts/e2e/manual.ts`: takes the pictures of the manual from the running program and makes the PDF files.

## Settings for special cases

| Variable | What it does |
|---|---|
| `PORT` | The first port to try. By default the port of last time, then 18890 and up. |
| `VSS_CONFIG_PATH` | Keeps the settings file (and what lies beside it) somewhere else. |
| `VSS_KEY_FILE` | Keeps API keys in this file instead of Windows Credential Manager. |
| `VSS_CACHE_PATH`, `VSS_CACHE_MB` | Where past translations are kept and how much space they may take (256 MB; `0` turns it off). |
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_TRANSLATE_API_KEY` | Used when no key is saved for that service. |

## Built with

The program (`src-server`) is Rust: tray icon, local server, translation services, history and settings in one file, without an async runtime. Its pages (`src-ui`) are React 19 with Vite and Tailwind CSS, shown by the Chrome or Edge that is already on the PC, so no second browser is shipped. Bun builds and tests the pages.

## Licence

Copyright (c) 2026 Yomumi. From version 1.0.7 the licence is MIT with the [Commons Clause](https://commonsclause.com), in [LICENSE](LICENSE). The source is open to read, change and share, but because of that condition this is not an open source licence. In plain words:

- **Use it freely**, also for streams, videos and clips that earn money. The Commons Clause is about selling the program, not about what you make with it.
- **Change it and pass it on for free**, with the licence.
- **Do not sell it**, or a product or service whose value is mainly this program.

Versions up to 1.0.6 came out under the MIT licence and stay under it. The ready-made Pro program from the store has [its own agreement](src-native/licenses/PRO.txt), with the same free use on streams.

The program contains software by others under their own licences. `bun scripts/notices.ts` prints them all, and the program has them under "© 2026 Yomumi" at the bottom of its window.
