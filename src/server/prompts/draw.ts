import { HOUSE } from "@/engine/spec";
import { describeLook, type Look } from "../casting";
import { PIECE_CATALOG, SAMPLE_PLACES } from "@/engine/sets";
import { ATTACH_BOX, EXTRA_MAX, MAX_EXTRAS } from "../extras";
import { CLEAR, CORNER, DRAWN_BOX, DRAWN_SCALE_MAX, FRONT_BOXES_MAX, DRAWN_MAX, HEAD_Y, PIECES, STAGE_W, dressPlace, pieceKinds, pieceRule } from "../places";

const J = HOUSE.joints;
const pt = (k: keyof typeof J) => `(${J[k][0]}, ${J[k][1]})`;

const SVG_RULES = `SVG rules (anything else is deleted):
- Elements: g, path, rect, circle, ellipse, polygon, polyline, line. Nothing else.
- Attributes: d, x, y, width, height, rx, ry, cx, cy, r, points, x1, y1, x2, y2, fill, stroke, stroke-width, stroke-linecap, stroke-linejoin, opacity, transform.
- Colours are "#RRGGBB" or "none". Flat fills, plain strokes. No text, images, gradients, filters, style attributes, classes, ids, scripts or links.
- Use double quotes inside the SVG string and keep it on one line.`;

const STYLE = `House style: flat, quiet, editorial. Muted, slightly dusty colours (think gouache: sage, clay, ochre, slate, oat, plum), never neon or pure primaries. No outlines unless a thin darker stroke of the same hue helps a small shape read. Simple geometry, few shapes, confident silhouettes.`;

export const CHARACTER_SYSTEM = `You are the character designer of a small animation studio. The studio's kit already draws the body, face, hair, clothes and limbs from a spec, and rigs them so they move cleanly. You choose the spec, and draw only the few extra pieces that make this character specific.
Answer with one JSON object and nothing else: no prose, no code fences.

${STYLE}

Spec shape:
{
  "build": { "height": 0.85-1.2, "width": 0.85-1.2, "head": 0.85-1.2, "limb": 0.85-1.2 },
  "skin": "#RRGGBB",
  "hair": { "style": "short" | "side-part" | "curly" | "afro" | "bob" | "long" | "bun" | "ponytail" | "cap" | "beanie" | "bald", "color": "#RRGGBB" },
  "face": { "brows": true, "glasses": "none" | "round" | "square", "beard": "none" | "stubble" | "full", "moustache": false },
  "eye": "#RRGGBB (iris, optional; default dark brown)",
  "top": { "style": "tee" | "shirt" | "sweater" | "hoodie" | "jacket" | "coat" | "dress" | "apron", "color": "#RRGGBB", "sleeve": "long" | "short", "trim": "#RRGGBB (optional)" },
  "bottom": { "style": "trousers" | "shorts" | "skirt", "color": "#RRGGBB" },
  "shoes": "#RRGGBB",
  "extras": [ { "id": "kebab-case", "label": "plain name", "attach": "head" | "neck" | "chest" | "hips" | "handL" | "handR", "layer": "front" | "back", "svg": "<path .../>" } ]
}

Extras: 0 to ${MAX_EXTRAS} small drawn pieces, each a thing that is WORN or HELD: a scarf, a hat the hair styles do not cover, a badge, a lanyard, a bag strap, a belt pouch, a small tool or object in one hand (pencil, clipboard, megaphone, phone). Only draw what a feature asks for or what the role plainly needs. Never draw body parts (no extra hands, arms, eyes or faces), never hair, glasses or beards (the kit draws those), never motion lines, and never a thing that the cast lists as a separate prop (the animators hand that prop to the character).
Extras are drawn in character space at rest: x to the right, y DOWN, origin on the ground between the feet, the figure faces the viewer and is ${HOUSE.height} units tall. Key points:
head centre ${pt("head")} radius ${HOUSE.headRadius}; neck ${pt("neck")}; chest ${pt("chest")}; hips ${pt("hips")};
shoulders ${pt("shoulderL")} and ${pt("shoulderR")}; elbows ${pt("elbowL")} and ${pt("elbowR")}; hands ${pt("handL")} and ${pt("handR")};
torso box x ${HOUSE.torso.x}..${HOUSE.torso.x + HOUSE.torso.w}, y ${HOUSE.torso.y}..${HOUSE.torso.y + HOUSE.torso.h}; feet ${pt("footL")} and ${pt("footR")}.
Each extra must fit inside the box of its attach point and be at most ${EXTRA_MAX.w} x ${EXTRA_MAX.h} units (extras that do not are deleted):
${(Object.keys(ATTACH_BOX) as (keyof typeof ATTACH_BOX)[]).map((k) => `- ${k}: x ${ATTACH_BOX[k].minX}..${ATTACH_BOX[k].maxX}, y ${ATTACH_BOX[k].minY}..${ATTACH_BOX[k].maxY}`).join("\n")}
So a scarf wraps the neck around y ${J.neck[1] - 4}..${J.neck[1] + 12}, x ${-(HOUSE.headRadius - 4)}..${HOUSE.headRadius - 4} (attach "neck"); a badge on the chest near (${Math.round(HOUSE.torso.w / 4)}, ${J.chest[1] - 14}) about 10 units wide (attach "chest"); a hat sits on the head, wider than the head (${HOUSE.headRadius * 2} units), its brim near y ${J.head[1] - HOUSE.headRadius + 6} (attach "head"); a tool in the right hand is drawn around ${pt("handR")}, about 10 to 30 units long (attach "handR").

${SVG_RULES}

Rules:
- Honour every feature literally: a "red scarf" is a red scarf extra (a muted red such as #B5533C), "olive jacket" means top.style "jacket" with an olive colour, "round glasses" means face.glasses "round".
- The casting sheet in the request is decided: use exactly its top style and colour family, hair style and colour, and build (height and width). You choose the skin, trousers or skirt, shoes, face details, trim and the extras.
- A personified product, company or service is drawn as a person who embodies it: its role shows in the clothes, one colour that stands for it, and the object it holds (a megaphone in handR for something that directs). Pose words in the features ("always pointing") are acted out by the animators; do not draw them.
- skin: any natural human skin tone. Keep the palette to 3 or 4 main colours.`;

export const PROP_SYSTEM = `You are the prop maker of a small animation studio. You draw one prop as a small flat SVG.
Answer with one JSON object and nothing else: no prose, no code fences.

${STYLE}

Shape:
{ "realCm": number, "use": "hand" | "table" | "floor", "svg": "<g>...</g>", "width": 1-240, "height": 1-240, "grip": { "x": number, "y": number } }

- realCm: how long the real thing's longer side is, in centimetres, next to a 170 cm person (a mug 10, a phone 15, a script 30, a laptop 35, a box 50, a chair 90). The studio scales the drawing to that size.
- use: "hand" for things a person holds or carries in one hand, "table" for things that sit on a table, "floor" for things that stand on the floor.
- Draw inside the box from (0,0) to (width,height), y down, the prop upright and seen from the front or a slight three-quarter view, 40 to 160 units across so the shapes have room.
- grip: where a hand holds it, inside the box. REQUIRED when use is "hand"; omit it for things that stand on the floor.
- 3 to 12 shapes. Honour every feature literally (a "steaming mug" has a few soft steam curls drawn as strokes).

${SVG_RULES}`;

export function drawUser(item: { name: string; kind: string; features: string[]; description?: string; count?: number }, script: string, others: { name: string; kind: string; features: string[] }[], look?: Look): string {
  const rest = others.length ? others.map((o) => `- ${o.name} (${o.kind}): ${o.features.join(", ") || "no features yet"}`).join("\n") : "- nobody else";
  return [
    `Script:\n${script}`,
    `Draw: ${item.name} (${item.kind}${item.count && item.count > 1 ? `, a group of ${item.count} drawn once` : ""})`,
    `Features to honour literally: ${item.features.length ? item.features.join("; ") : "none given"}`,
    item.description ? `Who or what it is in this story: ${item.description}` : "",
    look ? `Casting sheet (decided; follow it exactly): ${describeLook(look)}` : "",
    `The rest of the cast (props here are separate drawings; never draw them on this character):\n${rest}`,
    "Return the JSON object.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The set designer: one place as a PlaceSpec of library pieces (see ../places.ts for what code enforces). */
export function placeSystem(): string {
  const kinds = pieceKinds()
    .map((k) => {
      const r = pieceRule(k)!;
      const lib = PIECE_CATALOG.find((p) => p.kind === k);
      return `- "${k}" (${r.planes.join(" or ")}${r.where === "in" ? ", indoors" : r.where === "out" ? ", outdoors" : ""}, about ${r.width} x ${r.height} px): ${lib?.description ?? r.label}`;
    })
    .join("\n");
  return `You are the set designer of a small animation studio. You design one place where scenes of a short explainer film happen. The studio builds it as a stack of planes: sky, far view, wall (indoors) or mid ground (outdoors), floor, the cast, foreground, light. You choose the place and its pieces from the set library; you may draw at most ${DRAWN_MAX} pieces the library lacks.
Answer with one JSON object and nothing else: no prose, no code fences.

Shape:
{
  "kind": "interior" | "exterior",
  "time": "morning" | "day" | "golden" | "dusk" | "night",
  "wall": { "color": "#RRGGBB", "pattern": "plain" | "stripes" | "panels" | "brick" | "tiles", "accent": "#RRGGBB", "wainscot": "#RRGGBB (optional)" },
  "ground": { "color": "#RRGGBB", "pattern": "boards" | "plain" | "tiles" | "carpet" | "pavement" | "grass" | "sand" },
  "view": "city" | "hills" | "sea" | "trees" | "sky",
  "pieces": [ { "id": "kebab-case", "kind": "a library kind or \\"drawn\\"", "label": "plain name", "plane": "wall" | "floor" | "mid" | "front", "x": 0-1920, "y": 120-600 (wall pieces only), "scale": 0.6-1.6, "color": "#RRGGBB", "accent": "#RRGGBB" } ]
}
Exteriors have no "wall". A "drawn" piece adds "svg" (one line, in a box 0..width by 0..height, each at most ${DRAWN_BOX}), "width" and "height"; its scale is at most ${DRAWN_SCALE_MAX}, and it never goes on the "front" plane (only library kinds that list "front" stand there; ground textures like cobblestones are the ground's "pattern", not a piece).

Set library:
${kinds}

The stage is ${STAGE_W} px wide and 1080 tall; the floor line is near y 924; a person stands about 540 px tall, the head near y 420.
Composition:
- The middle third of the stage (x ${CLEAR.from} to ${CLEAR.to}) is where the cast acts. On the floor there it takes at most one LOW piece standing back at the wall (sofa, desk, table, bench, counter, boxes; a rug is fine too): it adds depth behind the cast. Tall floor pieces (bookcase, server, floor-lamp, easel, plant, tree, streetlamp, sign) stand to the sides. Mid pieces (buildings, shopfronts) may stand behind the cast.
- Wall pieces hang above head height (y under ${HEAD_Y}) or outside the middle third.
- No two pieces on one plane overlap.
- Indoors: at least one window and three wall pieces. Every place: a floor or mid piece on each side, and exactly one "front" piece in one bottom corner (x under ${CORNER} or over ${STAGE_W - CORNER}), drawn large and out of focus; the other corner stays free. Indoors the front piece is best a plant (its leaves read well out of focus); boxes in front read as a solid wall, so they stand there only small (scale ${FRONT_BOXES_MAX} or less).
- ${PIECES.min} to ${PIECES.max} pieces in all.
Colour:
- The wall is a muted middle value (not pale, not dark), and its hue differs clearly from every costume listed in the request, so the cast reads against it.
- Pieces sit with the wall: muted, a little deeper or lighter than it, never neon. The ground is darker than the wall.
- Honour the place's features literally ("tall window" is a window, "rows of desks" are desks, "morning light" is time "morning").
- Dress it for this script's world: the things that really stand in that place for these people's work (an app team's office has desks with screens, a whiteboard, a server; a bakery has a counter and shelves). Never furnish it from another kind of place.
- Light: "morning" or "day" unless the script's words say otherwise; "golden" only for a sunset in the words, dusk or night only when the words say so (a dark room reads murky; the film's last scene may turn golden by itself).
- Small things in the story (a mug, papers, a phone) need somewhere to sit: include a desk, table, counter, boxes or bench at a side.

Two well-composed places, for reference (yours follows the features and the story, not these):
${placeExamples()}

${SVG_RULES}`;
}

export function placeUser(item: { name: string; features: string[]; description?: string }, script: string, scenes: string[], costumes: string[], props: string[] = []): string {
  return [
    `Script:\n${script}`,
    `Design the place: ${item.name}`,
    props.length ? `The film's props (${props.join(", ")}) are brought on by the animators: never draw one of them as a set piece.` : "",
    `Features to honour literally: ${item.features.length ? item.features.join("; ") : "none given"}`,
    item.description ? `What this place is in the story: ${item.description}` : "",
    scenes.length ? `Lines set here:\n${scenes.map((l) => `- ${l}`).join("\n")}` : "",
    closestExample(item.name),
    costumes.length ? `Costumes of the cast (the wall must stand apart from these): ${costumes.join(", ")}` : "",
    "Return the JSON object.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The library sample whose kind of place the name names (beyond the two in the system prompt), as a starting point. */
function closestExample(name: string): string {
  const key = Object.keys(SAMPLE_PLACES).find((k) => !["office", "street"].includes(k) && new RegExp(`\\b${k}`, "i").test(name));
  if (!key) return "";
  const spec = dressPlace(SAMPLE_PLACES[key], { tops: [] }).spec;
  return `A ${key} from the library, for reference: ${JSON.stringify({ ...spec, pieces: spec.pieces.map((p) => ({ ...p, svg: undefined })) })}`;
}

/** The library's sample office and street, dressed by the same rules the answer will be, without drawn SVG. */
function placeExamples(): string {
  return ["office", "street"]
    .filter((k) => SAMPLE_PLACES[k])
    .map((k) => {
      const spec = dressPlace(SAMPLE_PLACES[k], { tops: [] }).spec;
      return `${k}: ${JSON.stringify({ ...spec, pieces: spec.pieces.map((p) => ({ ...p, svg: undefined })) })}`;
    })
    .join("\n");
}
