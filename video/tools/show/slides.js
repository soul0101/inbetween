// THE show config: clip sources, the slide/beat order and the live-demo steps.
// Hold points sit just before each fade-out, so the held frame is clean.
// Clip times are PART-relative seconds (same as video/src/timing.ts BEATS). The file and the part's start in it
// come from video/out/show/cues.json at runtime, as do the narration lines, so a re-render needs no edit here.
//
// SWAP: when video/out/show/{intro,outro,walkthrough}.mp4 exist they are used automatically.
// To force the old full render as a placeholder, set USE = "placeholder".
window.SHOW = {
  USE: "auto", // "auto" | "show" | "placeholder"

  // Which show file holds each part (its start in the file comes from cues.json "parts").
  PART_FILE: { pain: "intro", product: "intro", build: "intro", nexus: "intro", walkthrough: "walkthrough", feature: "outro" },

  SOURCES: {
    show: {
      intro: { src: "/out/show/intro.mp4", offset: 0 },
      walkthrough: { src: "/out/show/walkthrough.mp4", offset: 0 },
      outro: { src: "/out/show/outro.mp4", offset: 0 },
    },
    // The previous single render (video/out/inbetween-demo.mp4, 179.5 s), roughly aligned.
    placeholder: {
      intro: { src: "/out/inbetween-demo.mp4", offset: 0 },
      walkthrough: { src: "/out/inbetween-demo.mp4", offset: 88.5 },
      outro: { src: "/out/inbetween-demo.mp4", offset: 151.0 },
    },
  },

  // Section titles shown in the prompter.
  // Beats, in order. kind: "clip" (plays part[from,to] then holds the last frame),
  // "card" (a static slide), "live" (deck holds the handoff card; the prompter shows `steps`).
  // `extra`: lines said after the clip's own lines. `armed`: show the first frame, wait for Next to play.
  BEATS: [
    { id: "timeline", section: "Intro", kind: "clip", part: "pain", from: 0, to: 3.3, armed: true },
    { id: "rig", section: "Intro", kind: "clip", part: "pain", from: 3.3, to: 6 },
    { id: "price", section: "Intro", kind: "clip", part: "pain", from: 6, to: 10.5 },
    { id: "ai", section: "Intro", kind: "clip", part: "pain", from: 10.5, to: 20.2 },
    { id: "between", section: "Intro", kind: "clip", part: "pain", from: 20.2, to: 27.6 },
    { id: "product", section: "Intro", kind: "clip", part: "product", from: 0, to: 11.2 },
    { id: "built", section: "How I built it", kind: "clip", part: "build", from: 0, to: 12.8 },
    { id: "auto", section: "How I built it", kind: "clip", part: "build", from: 12.8, to: 17.6, // holds on the "88 calls" highlight (the kinetic counter after it never reaches 88 before the dashboard)
      extra: ["I'll show you the receipt at the end."] },
    { id: "jobs", section: "How I built it", kind: "clip", part: "nexus", from: 0, to: 11.4,
      extra: ["Let me show you."] },
    { id: "live", section: "Live demo", kind: "live" },
    { id: "receipt", section: "Closing", kind: "clip", part: "build", from: 20.9, to: 31.5, armed: true },
    { id: "dashboard", section: "Closing", kind: "clip", part: "feature", from: 0, to: 16.4 },
    { id: "inside", section: "Closing", kind: "clip", part: "feature", from: 16.4, to: 25.6 },
    { id: "endcard", section: "Closing", kind: "clip", part: "feature", from: 25.6, to: 31.6,
      extra: ["Inbetween. Script in, film out."] },
  ],

  // Hidden fallback (key B on the deck, or the prompter's Fallback button): the silent walkthrough.
  FALLBACK: { kind: "clip", part: "walkthrough", from: 0, to: 84.9 },

  // The live demo, step by step. `wait` = measured wait in the dry run; `copy` = inputs to paste.
  STEPS: [
    { do: "Click the app tab  ·  script is already in the editor",
      lines: ["Let's make one.", "Rosa's oven just died, and her street is raising money for a new one.", "Here's her story, five lines."],
      copy: [{ label: "Rosa's script", text: "Rosa has baked bread on this street for thirty years. One morning her old oven breaks, and Rosa looks worried. The whole street lines up outside to help. The neighbours carry in a new oven together. Now the bread is warm again, and everyone cheers." }] },
    { do: "Click Break down", wait: "~9 s",
      lines: ["Nexus reads it and works out who's in it: Rosa, her neighbours, the bakery, the ovens, even the bread."] },
    { do: "Click Draw cast", wait: "~14 s",
      lines: ["Now it draws everyone.", "This panel shows every job as it lands, and the model Nexus picked for it.", "I never chose one."] },
    { do: "Sidebar Characters › Rosa  ·  click Walk, Happy, Shocked, then Skeleton  ·  drag her hand",
      lines: ["And Rosa arrives already rigged.", "She can walk, wave, cheer. Look happy, worried, properly shocked.", "Nobody placed a single bone.", "If I want a pose, I just grab her hand and move it."] },
    { do: "Click Animate (header)  ·  then Scenes, play scene 4", wait: "~14 s",
      lines: ["I hit Animate, and under a minute after pasting, all five scenes are staged.", "And it's not a slideshow: the neighbours walk in, carry the new oven together, and everybody cheers."] },
    { do: "Click the Rosa label in the timeline (chip says Rosa)  ·  paste, Send", wait: "~4 s",
      lines: ["Say I want Rosa in a red apron. I just ask.", "It's a tiny job, so Nexus hands it to a small, fast model: under two seconds, a fraction of a cent.", "And there's only one Rosa, so she's red in every scene."],
      copy: [{ label: "Note 1", text: "Make her whole apron bright red" }] },
    { do: "Scene 5  ·  left sidebar Layers › Light › click Dusk  (then Morning to compare, optional)",
      lines: ["And every layer is mine to change.", "One click, and the whole scene goes to dusk. No re-roll, no model call."] },
    { do: "Sidebar Export  ·  click Download (top right)", wait: "~20 s render",
      lines: ["Export, and it's a real video file, ready to post."] },
    { do: "Bottom-left \"N calls $X\" button opens the call sheet  ·  read the real numbers",
      lines: ["Every call, receipted: the whole film, fourteen jobs, for about [read the total].", "Even with Claude drawing the cast, Nexus kept it to a fraction of running everything on Opus. (read the %)"] },
    { do: "Switch to the deck tab, then Next",
      lines: [] },
  ],
};
