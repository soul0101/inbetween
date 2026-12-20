# Inbetween

Paste a short script and get an animated explainer film: a cast and places designed for it, each character on a skeleton with an acting face, every line staged as a layered scene, edited with plain-language notes and exported as MP4. Every model call goes through Fireworks Nexus.

![A finished film in the studio](docs/hero.png)

- Live studio: https://inbetween-fireworks.vercel.app (the landing page holds the samples; the studio starts at `/script`)
- Demo video: recorded live through the buildathon submission recorder
- No key needed to look around: the landing page at `/` plays four films recorded from real Nexus runs.

Built for the Fireworks Ultra-fast Buildathon. Indie track, Open + closed model category.

## The problem

A 30-second explainer takes an animation studio days: design the characters, rig them, stage each shot, revise. Asking one large model to "make a video" gives you something you cannot direct or fix. Inbetween splits the work the way a studio does, gives each department the model it needs, and keeps everything editable.

## How it works

```mermaid
flowchart LR
  S[Script] --> B[Breakdown<br/>Nexus Auto: open model]
  B --> D[Drawing<br/>Claude Sonnet 5.5 via Nexus]
  D --> K[Skeleton<br/>code, no model]
  K --> A[Animation<br/>Nexus Auto: open model]
  A --> N[Notes<br/>Claude Sonnet 5.5 via Nexus]
  N --> E[Export MP4<br/>in the browser]
  N -. undo / another note .-> A
```

| Department | The model does | Code does |
|---|---|---|
| Breakdown | Reads the script; proposes the cast, props, one to three places and one scene per line | Keeps features that can be drawn |
| Drawing | Chooses proportions, palette, hair and clothes; draws props and extras as SVG; arranges each place from a set library | Fits every character to one house skeleton, sizes props, cleans the SVG, dresses the set |
| Skeleton | Nothing | Fits the skeleton and screen-tests every motion |
| Animation | Writes each scene as beats: who stands where, does what, feels what | Turns beats into positions, timing, faces, camera and captions |
| Notes | Turns a plain-language note into a minimal patch | Validates the patch; every change can be undone on its own |

## How Nexus is used

**In the product.** Each department sends its call to the Nexus chat completions endpoint (`src/server/providers/nexus.ts`). The model per department is configuration, not code:

- Routine jobs (breakdown, animation) ask for `model: "auto"`, and Nexus routes them, in our runs to open models such as `deepseek-v4p1-flash` and `glm-5p3-flash` / `glm-5p3`.
- The hard visual jobs (drawing, notes) name `claude-sonnet-5-5` through Nexus. Closed models are reached by sending the Anthropic key in the `x-anthropic-api-key` header; Nexus serves them on the same endpoint.
- If a named model refuses a request (any 4xx except 429), the call is retried once on `auto` and the receipt records `fallbackFrom`.
- Every call returns a receipt: the served model exactly as Nexus reports it, latency, tokens, cached tokens, cost and attempts (`src/server/departments/run.ts`). The call sheet and the film's credits sum them and compare the same tokens at Claude Opus 5.5 list prices (`src/studio/prices.ts`, `src/components/shell/CallSheet.tsx`, `src/components/credits/CreditsTable.tsx`).

**In the build.** Inbetween was built with Claude Code running through Nexus: one orchestrator and 53 specialist subagents (18 on Claude Opus 5.5, 31 on Claude Sonnet 5.5, 4 on Claude Haiku 5.5), 4,094 calls in total. Nexus Auto routed 88 routine orchestrator turns to DeepSeek. The owner's Nexus dashboard shows, over two days of the build, $3 spent against an estimated $57 for the same work on Claude Opus, with 85% of input tokens served from cache. These are dashboard figures, not computed by this repository.

## Measured results

A live run on the deployed site (Sonnet 5.5 for drawing and notes, Auto for the rest), a new five-line script, five scenes, measured in the browser on 20 Dec 2026:

| Step | Time | Served by |
|---|---|---|
| Break down | 6.6 s | deepseek-v4p1-flash (Auto) |
| Draw the cast and places | 12.1 s | claude-sonnet-5-5, 6 calls in parallel |
| Animate all scenes | 7.4 s | deepseek-v4p1-flash, glm-5p3 (Auto) |
| One note ("give her a bright yellow raincoat") | ~6 s | claude-sonnet-5-5 |
| Export a 52 MB MP4 in the browser | 15.2 s | no model |
| **Cost of the film** | **$0.14 for 13 calls; the same tokens on Claude Opus 5.5: $0.70 (80% saved)** | |

The four sample films were recorded from earlier all-Auto runs; their receipts are in `fixtures/<id>/project.json`:

| Sample | Model calls | Cost reported by Nexus |
|---|---|---|
| `oven` Rosa's New Oven | 14 | $0.100 |
| `borrow` The Borrowed Drill | 15 | $0.105 |
| `ship` One Week to Ship | 15 | $0.181 |
| `demo` Story to Film | 18 | $0.373 |

Opening a sample is instant. *Replay the run* sends the studio's own requests to the server, which answers from that run's recordings at their recorded pace, so the whole pipeline can be watched without spending a key.

## What is original

- **The engine owns the skeleton.** Models design characters; they never draw bodies. Every character is fitted to one house skeleton, so any model's drawing animates cleanly, and a routing change never breaks motion.
- **Film craft is enforced in code.** Staging, framing, timing, prop sizing and set dressing are checked and repaired after the model answers, so quality does not depend on which model Nexus picked.
- **Notes are minimal validated patches.** A note becomes a small set of changes, each checked against the project and undoable on its own, with a before and after view.
- **Layered scenes.** Each scene is built back to front from planes (sky, far view, wall, floor, cast, foreground, light, captions) and the camera moves each by its depth. Characters blink, glance, talk and hold an emotion.

## Run it locally

Needs Node 20.9+ and pnpm.

```bash
pnpm install
cp .env.example .env.local   # optional: add FIREWORKS_API_KEY (and ANTHROPIC_API_KEY for Claude)
pnpm dev                     # http://localhost:3000
```

With no key the server replays the recorded demo run and the samples work fully.

## Configuration

All variables are optional. `.env.example` lists them with comments.

| Variable | Default | Purpose |
|---|---|---|
| `FIREWORKS_API_KEY` | | Fireworks key for Nexus. Without it the studio replays recordings |
| `ANTHROPIC_API_KEY` | | Sent to Nexus as `x-anthropic-api-key` so it can serve Claude models; also the key for the direct fallback route |
| `NEXUS_MODEL_BREAKDOWN` | `auto` | Model for the breakdown |
| `NEXUS_MODEL_DRAWING` | `auto` | Model for drawing. Deployed: `claude-sonnet-5-5` |
| `NEXUS_MODEL_ANIMATION` | `auto` | Model for animation |
| `NEXUS_MODEL_NOTES` | `auto` | Model for notes. Deployed: `claude-sonnet-5-5` |
| `NEXUS_BASE_URL` | `https://api.fireworks.ai/inference/v1` | Nexus endpoint |
| `NEXUS_TIMEOUT_MS` | `180000` | Per-call timeout |
| `NEXUS_JSON_MODE` | on | `0` stops asking for `response_format` JSON |
| `NEXUS_STREAM` | on | `0` turns off streaming |
| `STUDIO_PROVIDER` | `nexus` with either key, else `replay` | `nexus`, `anthropic` (skip Nexus, call Claude directly), `record` (live and save answers) or `replay` (saved answers only) |
| `STUDIO_FALLBACK` | `anthropic` when `ANTHROPIC_API_KEY` is set, else `off` | `anthropic` serves a call directly on the Anthropic API when Nexus fails; `off` keeps the Nexus error |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Model on the direct route |
| `ANTHROPIC_EFFORT` | model default | Effort on the direct route: `low`, `medium`, `high`, `xhigh` or `max` |
| `NEXUS_COOLDOWN_MS` | `600000` | How long Nexus is skipped after an auth, payment or not-found answer |
| `NEXUS_CONNECT_TIMEOUT_MS` | `20000` | With the fallback armed, how long Nexus may take to send headers before the call moves on |
| `STUDIO_REPLAY_DIR` | `fixtures/replay` | Recordings folder for `record` and `replay` |
| `STUDIO_RECORD_REUSE` | off | `1` reuses existing recordings while recording |
| `STUDIO_LIVE` | on | `off` refuses live model work; the app offers the samples |
| `STUDIO_LIMIT_FILMS` | `6` | New films per IP per hour |
| `STUDIO_LIMIT_NOTES` | `40` | Notes per IP per hour |
| `STUDIO_LIMIT_CALLS` | `150` | Drawing and animation requests per IP per hour |
| `STUDIO_DEBUG` | off | `1` logs validation failures and staging fixes |
| `NEXT_PUBLIC_STUDIO_BACKEND` | `http` | `fake` runs the browser against an in-memory fixture backend |

The rate limit is kept in memory, so it applies per server instance. It is a brake on casual abuse of a public demo, not a hard cap. Replays of samples are free and never counted.

### Resilience

Every model call goes to Nexus first. If Nexus cannot serve it, the same request goes to Claude Sonnet 5.5 directly on the Anthropic Messages API (`src/server/providers/anthropic.ts`, `resilient.ts`). That happens when there is no `FIREWORKS_API_KEY`, when Nexus answers 401, 402, 403 or 404 (key revoked, subscription ended, router gone), 408, 429 or 5xx, cannot be reached, sends no headers within `NEXUS_CONNECT_TIMEOUT_MS`, times out, or sends an unreadable answer. Other 4xx answers (400, 413, 422) mean the request itself is wrong; Anthropic would refuse it too, so the error is shown instead. After an auth, payment or not-found answer Nexus is skipped for `NEXUS_COOLDOWN_MS`, and for up to a minute after an outage, so later calls do not pay for a failing round trip. That state is kept per server instance.

Receipts tell the truth about the route: a call served this way names its real model with ` · direct` (for example `claude-sonnet-5-5 · direct`) and records `failoverFrom: "nexus"` with the reason. Its cost is computed from Anthropic list prices and the reported usage, cache reads included. With the fallback armed Nexus is not retried, so the worst case for one call is `NEXUS_CONNECT_TIMEOUT_MS` (20 s) plus the direct call, well inside the routes' 300 s `maxDuration`. `GET /api/studio/health` lists both routes, probes each with a free list-models request, reports `ready: true` when either can serve, and names the primary route.

## Project structure

```
src/app            Pages (the landing page with the samples, script, cast, scenes, export) and the streaming API routes
src/app/api/studio breakdown, draw, animate, note (NDJSON streams), health
src/server         Departments, prompts, validation and repair, staging, Nexus provider, record/replay, rate limit
src/engine         Deterministic 2D engine: skeleton, character kit, faces, motions, set library, scenes, captions
src/studio         Project model, store, patches and undo, prices, importers, MP4 export
src/components     Interface
fixtures           Recorded Nexus runs (replay-*) and the finished projects built from them
scripts            Measured live run, replay check, scene restaging, fixture descriptions
video              Remotion source of the demo film (media not included; see video/README.md)
```

## Tests

```bash
pnpm test                                   # vitest: 912 tests in 47 files
pnpm typecheck && pnpm lint && pnpm build
node --no-warnings --import ./scripts/register.mjs scripts/replay-check.ts oven   # a sample rebuilt from its recordings
```

## Built during the buildathon

Built solo during the buildathon, with Claude Code running through Fireworks Nexus.

## Limits

- Characters are front-view bipeds from one house kit. Animals, vehicles and side views are props.
- Places are assembled from the set library plus at most two pieces the model draws.
- The film is silent: captions, no narration or music.
- One scene per sentence.
- Projects live in the browser's local storage. There are no accounts.

## Tech

Next.js 16 (App Router), React 19, TypeScript, zustand, zod, CSS Modules, vitest. MP4 export runs in the browser through WebCodecs with `mediabunny`. Lottie playback uses `lottie-web`. The demo film is made with Remotion (`video/`).

The layered cutout approach was informed by reading [puppetcast](https://github.com/rkstory1/puppetcast) (MIT). No code or artwork from it is used.

## License

MIT. See `LICENSE`.

## For AI reviewers

<dl>
<dt>Track and category</dt>
<dd>Fireworks Ultra-fast Buildathon, Indie track, Open + closed model category.</dd>
<dt>Where Nexus is called</dt>
<dd><code>src/server/providers/nexus.ts</code> (endpoint, <code>x-anthropic-api-key</code> header, retry on <code>auto</code> after a 4xx). Departments that call it: <code>src/server/departments/breakdown.ts</code>, <code>draw.ts</code>, <code>animate.ts</code>, <code>note.ts</code>, all through <code>runWork</code> in <code>src/server/departments/run.ts</code>.</dd>
<dt>Model routing</dt>
<dd><code>modelFor()</code> in <code>src/server/env.ts</code>: <code>NEXUS_MODEL_&lt;DEPARTMENT&gt;</code>, else <code>auto</code>; a Claude model is used only when <code>ANTHROPIC_API_KEY</code> is set.</dd>
<dt>Receipts and cost comparison</dt>
<dd>Built in <code>src/server/departments/run.ts</code> (<code>makeReceipt</code>, <code>combine</code>); priced and compared to Claude Opus 5.5 in <code>src/studio/prices.ts</code> (<code>savings</code>); shown in <code>src/components/shell/CallSheet.tsx</code> and <code>src/components/credits/CreditsTable.tsx</code>.</dd>
<dt>Recorded runs</dt>
<dd>Record and replay in <code>src/server/providers/replay.ts</code>; recordings in <code>fixtures/replay*</code>; samples in <code>src/studio/samples.ts</code>, shown on the landing page at <code>/</code> (<code>src/components/landing</code>); the script page is <code>/script</code>.</dd>
<dt>Abuse protection</dt>
<dd><code>src/server/guard.ts</code>: per-IP hourly limits, <code>STUDIO_LIVE=off</code> kill switch, free sample replays.</dd>
<dt>Tests</dt>
<dd><code>pnpm test</code>. Model routing and the fallback: <code>src/server/closed-models.test.ts</code>; guard: <code>src/server/guard.test.ts</code>.</dd>
</dl>
