# Demo film

The source of the Inbetween demo video, made with [Remotion](https://www.remotion.dev). It is a separate package from the app: its own `package.json` and lockfile. The app's TypeScript, lint and tests ignore this folder.

## What is here

- `src/` the composition: `Main.tsx` (the full film), `parts/` (one file per section), `components/`, `data/` (the build ledger and cue timings), `theme.ts`, `timing.ts`.
- `scripts/` media scanning, cue alignment and the ledger seed (`seed-ledger.mjs` reads `scripts/rosa-session.project.json`, a recorded studio session).
- `tools/` the screen recorder, the retime and transcription helpers, and the matting pipeline used for presenter takes.
- `public/` small assets that ship: `art/`, `dash/`, `shots/`, `layers/`, `grain.png`, `audio/music-bed.json`.

## Media is not in the repository

Presenter takes (`public/me/`), screen recordings (`public/rec/`), rendered films (`public/film/`), audio files (`public/audio/*.wav`), renders (`out/`) and the Python environments under `tools/` are kept out of git. `scripts/scan-media.mjs` records which media is present (`src/data/media.json`, `src/data/me.json`) before each preview or render. Without the media, sections that use it render empty; the source, timing and layout are all here.

## Commands

```bash
cd video
pnpm install
pnpm studio      # preview in Remotion Studio
pnpm render      # out/inbetween-demo.mp4 (needs the media above)
```
