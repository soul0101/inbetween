/**
 * Group members (a cast item with `count` > 1): the same outfit worn by different people. Member 0 is
 * the group's own spec; every other member gets a deterministic variation of hair, skin, build and
 * face (glasses, beard), with the garments and extras kept and a small lightness shift on the top.
 * Stable for a given character id and index (no randomness: a seeded hash).
 */
import type { CharacterSpec, HairStyle, Hex } from "../spec";

/** Hair that is part of a uniform (a cap, a beanie) stays; other hair varies among these. */
const HAIR: HairStyle[] = ["short", "side-part", "curly", "afro", "bob", "long", "bun", "ponytail", "bald"];
const HEADWEAR = new Set<HairStyle>(["cap", "beanie"]);
const HAIR_COLORS: Hex[] = ["#2B1E18", "#3A2A22", "#5A3B2A", "#7A5034", "#A0703F", "#C9A26B", "#D9D3C7", "#8E8A84", "#6E2E1F", "#1E1A1A"];
const SKINS: Hex[] = ["#F1CDB0", "#E6BE9E", "#DDA98A", "#C99672", "#B67F5E", "#9C6648", "#7E4E36", "#5E3A28"];

/** FNV-1a over the id and index, then a xorshift stream: deterministic numbers in [0, 1). */
function stream(id: string, index: number): () => number {
  let h = 2166136261;
  for (const ch of `${id}#${index}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  let s = h >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** A hex colour made lighter (k > 0) or darker (k < 0) by a share of the way to white or black. */
function lightness(hex: string, k: number): Hex {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = parseInt(m[1], 16);
  const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k)));
  return `#${ch.map((c) => clamp(c, 0, 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/** Pick from a list, avoiding one value (when the list has another). */
function pick<T>(r: () => number, list: T[], avoid?: T): T {
  const pool = list.length > 1 && avoid !== undefined ? list.filter((v) => v !== avoid) : list;
  return pool[Math.floor(r() * pool.length) % pool.length];
}

/**
 * Member `index` (0-based) of a group drawn from `spec`. Index 0 returns the spec unchanged, so the
 * group's cast card shows member 1. Pure and stable for (characterId, index).
 */
export function memberSpec(spec: CharacterSpec, characterId: string, index: number): CharacterSpec {
  if (!spec || index <= 0) return spec;
  const r = stream(characterId, index);
  const hairStyle = HEADWEAR.has(spec.hair.style) ? spec.hair.style : pick(r, HAIR, spec.hair.style);
  const hairColor = pick(r, HAIR_COLORS, spec.hair.color);
  const skin = pick(r, SKINS, spec.skin);
  const b = spec.build;
  const build = {
    height: round(clamp(b.height * (0.93 + r() * 0.12), 0.85, 1.2)),
    width: round(clamp(b.width * (0.93 + r() * 0.14), 0.85, 1.2)),
    head: round(clamp(b.head * (0.97 + r() * 0.06), 0.85, 1.2)),
    limb: b.limb,
  };
  const g = r();
  const glasses: CharacterSpec["face"]["glasses"] = spec.face.glasses !== "none" ? (g < 0.5 ? "none" : spec.face.glasses) : g < 0.14 ? "round" : g < 0.24 ? "square" : "none";
  const d = r();
  const beard: CharacterSpec["face"]["beard"] = spec.face.beard !== "none" ? (d < 0.5 ? "none" : spec.face.beard) : d < 0.14 ? "stubble" : d < 0.22 ? "full" : "none";
  const shift = (r() - 0.5) * 0.16;
  return {
    ...spec,
    build,
    skin,
    hair: { style: hairStyle, color: hairColor },
    face: { ...spec.face, glasses, beard },
    top: { ...spec.top, color: lightness(spec.top.color, shift) },
  };
}

/**
 * Which member of group `castId` a scene actor is: the number the server gives it (`<castId>-<n>`,
 * 1-based) or else its order among the scene's actors of that group.
 */
export function memberIndex(actorId: string, castId: string, sceneActorIds: string[]): number {
  const m = new RegExp(`^${castId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)$`).exec(actorId);
  if (m) return Math.max(0, Number(m[1]) - 1);
  return Math.max(0, sceneActorIds.indexOf(actorId));
}

/** Rig key of member `index` of a group (member 0 is the cast id itself). */
export const memberRigId = (castId: string, index: number) => (index <= 0 ? castId : `${castId}~${index + 1}`);
