/**
 * Draws one film frame onto a 1920 x 1080 canvas. The frame is rendered by the player's own
 * component (`ScenePicture`) into a hidden root, so the file shows exactly what the player shows.
 * Text is given its computed font properties inline and the faces it uses are embedded, because
 * an SVG drawn as an image sees neither the page's CSS nor its fonts.
 */
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { ScenePicture } from "@/components/scenes/SceneArt";
import { FINISH, grainPixels } from "@/engine/look/grain";
import { STAGE } from "@/engine/types";
import { composeScene } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { embedFaces, familyNames, pageFaces, pickFaces, type Face, type TextUse } from "./fonts";

const SVG_NS = "http://www.w3.org/2000/svg";
const TEXT_PROPS = ["font-family", "font-size", "font-weight", "font-style", "letter-spacing", "word-spacing", "fill", "fill-opacity"] as const;

export class FrameRenderer {
  readonly width = STAGE.width;
  readonly height = STAGE.height;
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private host: HTMLDivElement;
  private root: Root;
  private faces: Face[];
  private css = new Map<string, Promise<string>>();
  private grainCanvas: HTMLCanvasElement | null = null;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    const ctx = this.canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("This browser cannot draw the film");
    this.ctx = ctx;
    this.host = document.createElement("div");
    this.host.setAttribute("aria-hidden", "true");
    Object.assign(this.host.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: `${this.width}px`,
      visibility: "hidden",
      pointerEvents: "none",
      zIndex: "-1",
      contain: "strict",
      height: `${this.height}px`,
    });
    document.body.appendChild(this.host);
    this.root = createRoot(this.host);
    this.faces = pageFaces();
  }

  /** Render the scene at local time t and paint it onto the canvas. */
  async draw(doc: SceneDoc, cast: CastItem[], t: number, signal?: AbortSignal): Promise<void> {
    flushSync(() => this.root.render(<ScenePicture doc={doc} cast={cast} t={t} />));
    const live = this.host.querySelector("svg");
    const ctx = this.ctx;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, this.width, this.height);
    if (!live) return;
    const markup = await this.serialize(live, signal);
    const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      img.decoding = "sync";
      img.src = url;
      await img.decode();
      ctx.drawImage(img, 0, 0, this.width, this.height);
    } finally {
      URL.revokeObjectURL(url);
    }
    this.finish(doc, cast);
  }

  /**
   * The paper grain, as the player lays it: the player draws it from an image made on the page,
   * which an SVG drawn as an image cannot load, so it goes onto the canvas here (same pixels,
   * same blend, the scene's strength). The vignette is plain SVG and is already in the frame.
   */
  private finish(doc: SceneDoc, cast: CastItem[]) {
    let grain = 0;
    try {
      grain = composeScene(doc, cast).scene.look?.grain ?? 0;
    } catch {
      grain = 0;
    }
    if (!(grain > 0)) return;
    if (!this.grainCanvas) {
      const cv = document.createElement("canvas");
      cv.width = this.width;
      cv.height = this.height;
      cv.getContext("2d")?.putImageData(new ImageData(grainPixels(this.width, this.height) as Uint8ClampedArray<ArrayBuffer>, this.width, this.height), 0, 0);
      this.grainCanvas = cv;
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = FINISH.grainBlend;
    ctx.globalAlpha = Math.min(1, grain);
    ctx.drawImage(this.grainCanvas, 0, 0);
    ctx.restore();
  }

  private async serialize(live: SVGSVGElement, signal?: AbortSignal): Promise<string> {
    const copy = live.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", SVG_NS);
    copy.setAttribute("width", String(this.width));
    copy.setAttribute("height", String(this.height));
    copy.removeAttribute("class");
    copy.style.width = "";
    copy.style.height = "";
    // Page-made images (the grain) cannot load inside an SVG image; the canvas adds the grain.
    copy.querySelectorAll("image").forEach((im) => {
      if ((im.getAttribute("href") ?? im.getAttribute("xlink:href") ?? "").startsWith("blob:")) im.remove();
    });

    const liveText = live.querySelectorAll<SVGElement>("text, tspan, textPath");
    if (liveText.length) {
      const copyText = copy.querySelectorAll<SVGElement>("text, tspan, textPath");
      const use: TextUse = { families: new Set(), weights: new Set(), codepoints: new Set() };
      liveText.forEach((el, i) => {
        const cs = getComputedStyle(el);
        const target = copyText[i];
        for (const p of TEXT_PROPS) target.style.setProperty(p, cs.getPropertyValue(p));
        for (const f of familyNames(cs.fontFamily)) use.families.add(f);
        use.weights.add(Number(cs.fontWeight) || 400);
        for (const ch of el.textContent ?? "") if (ch.trim()) use.codepoints.add(ch.codePointAt(0)!);
      });
      const faces = pickFaces(this.faces, use);
      if (faces.length) {
        const key = faces.map((f) => `${f.url}|${f.weight}|${f.style}|${f.unicodeRange}`).join("\n");
        let css = this.css.get(key);
        if (!css) {
          css = embedFaces(faces, signal);
          this.css.set(key, css);
        }
        const style = document.createElementNS(SVG_NS, "style");
        style.textContent = await css;
        copy.insertBefore(style, copy.firstChild);
      }
    }
    return new XMLSerializer().serializeToString(copy);
  }

  dispose() {
    this.root.unmount();
    this.host.remove();
  }
}
