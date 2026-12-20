/**
 * Screen test: deterministic checks that a rig is fit to animate.
 * Samples every library motion for the rig's template and reports pass/fail per check,
 * per motion, with plain-language reasons.
 */
import { boneTransforms } from "./fk";
import { sampleMotion, sampleRaw } from "./motion";
import { LIBRARY } from "./motions";
import { distanceToBox, emptyBox, isEmpty, svgBox, transformBox, unionBox, type Box } from "./svgbbox";
import type { Motion, Pose, Rig } from "./types";
import { getTemplate } from "./types";

export type CheckId = "joints" | "parts-bound" | "part-pivot" | "motion-bounds" | "joint-limits" | "loop";

export interface CheckResult {
  check: CheckId;
  /** Motion id for per-motion checks. */
  motion?: string;
  /** Part or bone the result is about, when relevant. */
  subject?: string;
  pass: boolean;
  reason: string;
}

export interface ScreenTestReport {
  rig: string;
  pass: boolean;
  samplesPerMotion: number;
  results: CheckResult[];
  /** Plain-language summary of failures (empty when passing). */
  failures: string[];
}

export interface ScreenTestOptions {
  samples?: number;
  motions?: Record<string, Motion>;
  /** Max distance (character units) between a part's box and its bone pivot. */
  pivotTolerance?: number;
  /** Bounds are expanded by this fraction of the rig's larger dimension on every side. */
  boundsMargin?: number;
  /** Degrees of slack on template joint limits. */
  limitSlack?: number;
  /** Max allowed difference between the first and last pose of a loop (degrees / units). */
  loopTolerance?: number;
}

const round = (v: number) => Math.round(v * 10) / 10;

export function partBox(svg: string, alt?: string): Box {
  const b = svgBox(svg);
  return alt ? unionBox(b, svgBox(alt)) : b;
}

/** World box of all parts in a pose (character space). */
export function poseBox(rig: Rig, pose: Pose): Box {
  const bones = boneTransforms(rig, pose);
  let box = emptyBox();
  for (const part of rig.parts) {
    const m = bones[part.bone];
    if (!m) continue;
    box = unionBox(box, transformBox(m, partBox(part.svg, part.alt?.svg)));
  }
  return box;
}

function sampleTimes(motion: Motion, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(motion.loop ? (i / n) * motion.duration : (i / (n - 1)) * motion.duration);
  return out;
}

function poseDiff(a: Pose, b: Pose): { what: string; amount: number } {
  let worst = { what: "", amount: 0 };
  for (const bone of new Set([...Object.keys(a.rot), ...Object.keys(b.rot)])) {
    const d = Math.abs((a.rot[bone] ?? 0) - (b.rot[bone] ?? 0));
    if (d > worst.amount) worst = { what: bone, amount: d };
  }
  for (const ch of ["dx", "dy"] as const) {
    const d = Math.abs(a.root[ch] - b.root[ch]);
    if (d > worst.amount) worst = { what: `root.${ch}`, amount: d };
  }
  for (const ch of ["sx", "sy"] as const) {
    const d = Math.abs(a.root[ch] - b.root[ch]) * 100;
    if (d > worst.amount) worst = { what: `root.${ch}`, amount: d };
  }
  return worst;
}

export function screenTest(rig: Rig, opts: ScreenTestOptions = {}): ScreenTestReport {
  const samples = opts.samples ?? 24;
  const tol = opts.pivotTolerance ?? 12;
  const marginFrac = opts.boundsMargin ?? 0.5;
  const slack = opts.limitSlack ?? 1;
  const loopTol = opts.loopTolerance ?? 0.5;
  const results: CheckResult[] = [];
  const template = getTemplate(rig.template);
  const boneIds = new Set(template.bones.map((b) => b.id));

  // 1. Every required bone has a joint; no stray joints.
  const missing = template.bones.filter((b) => !b.optional && !rig.joints[b.id]).map((b) => b.id);
  const stray = Object.keys(rig.joints).filter((id) => !boneIds.has(id));
  const badJoint = Object.entries(rig.joints)
    .filter(([, p]) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))
    .map(([id]) => id);
  results.push({
    check: "joints",
    pass: missing.length === 0 && stray.length === 0 && badJoint.length === 0,
    reason:
      missing.length + stray.length + badJoint.length === 0
        ? `All ${template.bones.filter((b) => !b.optional).length} required bones of "${template.id}" have joints.`
        : [
            missing.length ? `Missing joints for: ${missing.join(", ")}.` : "",
            stray.length ? `Joints not in the template: ${stray.join(", ")}.` : "",
            badJoint.length ? `Joints with invalid coordinates: ${badJoint.join(", ")}.` : "",
          ]
            .filter(Boolean)
            .join(" "),
  });
  // An optional child needs its parent.
  for (const b of template.bones) {
    if (rig.joints[b.id] && b.parent && !rig.joints[b.parent]) {
      results.push({
        check: "joints",
        subject: b.id,
        pass: false,
        reason: `Bone ${b.id} has a joint but its parent ${b.parent} does not.`,
      });
    }
  }

  // 2. Every part is bound to an existing bone with a joint.
  for (const part of rig.parts) {
    const ok = boneIds.has(part.bone) && !!rig.joints[part.bone];
    results.push({
      check: "parts-bound",
      subject: part.id,
      pass: ok,
      reason: ok
        ? `Part "${part.id}" is bound to ${part.bone}.`
        : boneIds.has(part.bone)
          ? `Part "${part.id}" is bound to ${part.bone}, which has no joint in this rig.`
          : `Part "${part.id}" is bound to "${part.bone}", which is not a bone of the ${template.id} template.`,
    });
  }

  // 3. Each part's box contains (or nearly touches) its bone's pivot. A detail part
  //    (eyes, mouth) may instead sit inside a part of the same bone that does.
  const anchored = new Map<string, Box[]>();
  const pending: { part: Rig["parts"][number]; box: Box; d: number }[] = [];
  for (const part of rig.parts) {
    const pivot = rig.joints[part.bone];
    const box = partBox(part.svg, part.alt?.svg);
    if (!pivot) continue;
    if (isEmpty(box)) {
      results.push({ check: "part-pivot", subject: part.id, pass: false, reason: `Part "${part.id}" has no drawable shapes.` });
      continue;
    }
    const d = distanceToBox(box, pivot);
    if (d <= tol) {
      anchored.set(part.bone, [...(anchored.get(part.bone) ?? []), box]);
      results.push({
        check: "part-pivot",
        subject: part.id,
        pass: true,
        reason: `Part "${part.id}" covers its ${part.bone} pivot${d > 0 ? ` (within ${round(d)})` : ""}.`,
      });
    } else pending.push({ part, box, d });
  }
  for (const { part, box, d } of pending) {
    const hosts = anchored.get(part.bone) ?? [];
    // Inside a host, or (a piece behind or over it, such as a bun or an afro) overlapping it by a good margin.
    const within = (h: Box) =>
      (box.minX >= h.minX - tol && box.minY >= h.minY - tol && box.maxX <= h.maxX + tol && box.maxY <= h.maxY + tol) ||
      (Math.min(box.maxX, h.maxX) - Math.max(box.minX, h.minX) > tol && Math.min(box.maxY, h.maxY) - Math.max(box.minY, h.minY) > tol);
    const ok = hosts.some(within);
    results.push({
      check: "part-pivot",
      subject: part.id,
      pass: ok,
      reason: ok
        ? `Part "${part.id}" is a detail inside another ${part.bone} part that covers the pivot.`
        : `Part "${part.id}" is ${round(d)} units away from its ${part.bone} pivot (limit ${tol}) and does not sit on another ${part.bone} part; it will swing loose when the bone rotates.`,
    });
  }

  // Per-motion checks.
  const motions = opts.motions ?? LIBRARY[rig.template] ?? {};
  const margin = Math.max(rig.bounds.w, rig.bounds.h) * marginFrac;
  const limit = {
    minX: rig.bounds.x - margin,
    minY: rig.bounds.y - margin,
    maxX: rig.bounds.x + rig.bounds.w + margin,
    maxY: rig.bounds.y + rig.bounds.h + margin,
  };
  const structural = results.every((r) => r.pass || r.check === "part-pivot");

  for (const [id, motion] of Object.entries(motions)) {
    if (motion.template !== rig.template) continue;
    const times = sampleTimes(motion, samples);

    // 4. Stays within expanded bounds (and stays finite).
    if (structural) {
      let worst: { t: number; over: number } | null = null;
      let nan = false;
      for (const t of times) {
        const b = poseBox(rig, sampleMotion(motion, t));
        if (![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite)) {
          nan = true;
          break;
        }
        const over = Math.max(limit.minX - b.minX, limit.minY - b.minY, b.maxX - limit.maxX, b.maxY - limit.maxY);
        if (over > 0 && (!worst || over > worst.over)) worst = { t, over };
      }
      results.push({
        check: "motion-bounds",
        motion: id,
        pass: !nan && !worst,
        reason: nan
          ? `"${id}" produces invalid coordinates.`
          : worst
            ? `"${id}" leaves the expected area by ${round(worst.over)} units at ${round(worst.t * 100) / 100}s; a part is probably bound to the wrong bone or a joint is misplaced.`
            : `"${id}" stays inside the expected area at all ${samples} samples.`,
      });
    }

    // 5. Template joint limits (knees and elbows never bend backwards).
    const breaches: string[] = [];
    for (const b of template.bones) {
      if (!b.limits || !rig.joints[b.id]) continue;
      let worstVal = 0;
      let worstT = 0;
      let over = 0;
      for (const t of times) {
        const v = sampleMotion(motion, t).rot[b.id] ?? 0;
        const o = Math.max(b.limits[0] - v, v - b.limits[1]);
        if (o > over) {
          over = o;
          worstVal = v;
          worstT = t;
        }
      }
      if (over > slack) breaches.push(`${b.id} reaches ${round(worstVal)}° at ${round(worstT * 100) / 100}s (allowed ${b.limits[0]}..${b.limits[1]})`);
    }
    results.push({
      check: "joint-limits",
      motion: id,
      pass: breaches.length === 0,
      reason: breaches.length ? `"${id}": ${breaches.join("; ")}.` : `"${id}" keeps every joint inside its range.`,
    });

    // 6. Loops return to their first pose.
    if (motion.loop) {
      const first = sampleRaw(motion, 0);
      const last = sampleRaw(motion, 1);
      const nearEnd = sampleRaw(motion, 1 - 1e-4);
      const d = poseDiff(first, last);
      const d2 = poseDiff(first, nearEnd);
      const worst = d.amount >= d2.amount ? d : d2;
      const ok = worst.amount <= loopTol;
      results.push({
        check: "loop",
        motion: id,
        pass: ok,
        reason: ok
          ? `"${id}" loops cleanly.`
          : `"${id}" does not return to its first pose: ${worst.what} differs by ${round(worst.amount)} at the loop point.`,
      });
    }
  }

  const failures = results.filter((r) => !r.pass).map((r) => r.reason);
  return { rig: rig.id, pass: failures.length === 0, samplesPerMotion: samples, results, failures };
}
