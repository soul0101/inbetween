import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { castDescriptionProblems, describeScene, fallbackCastDescription, sceneDescriptionProblems } from "./describe";

interface Fixture {
  cast: CastItem[];
  scenes: SceneDoc[];
}
const load = (name: string): Fixture => JSON.parse(readFileSync(join(process.cwd(), "fixtures", name, "project.json"), "utf8"));

const bakery = load("bakery");
const rosa = bakery.cast.find((c) => c.id === "rosa")!;

describe("describeScene", () => {
  for (const name of ["bakery", "demo", "ship"]) {
    const fx = load(name);
    it(`gives one to three short sentences for every ${name} scene`, () => {
      for (const scene of fx.scenes) {
        const d = describeScene(scene, fx.cast);
        expect(d.length).toBeGreaterThan(0);
        expect(d.length).toBeLessThanOrEqual(200);
        expect(d.endsWith(".")).toBe(true);
        expect(d[0]).toBe(d[0].toUpperCase());
        expect(d).not.toMatch(/;/);
      }
    });
  }

  it("falls back to the scene line when nothing is staged", () => {
    const scene = { ...bakery.scenes[0], clips: [], actors: [] };
    expect(describeScene(scene, bakery.cast)).toBe(scene.line);
  });

  it("capitalises names as in the cast, carries a held prop in and adds the feeling", () => {
    const d = describeScene(bakery.scenes[3], bakery.cast);
    expect(d).toContain("The Neighbours carry in the New Oven, set it down");
    expect(d).toMatch(/Rosa .+, happy\./);
  });

  it("a group with one member on stage reads singular", () => {
    expect(describeScene(bakery.scenes[2], bakery.cast)).toContain("One of the Customers comes in");
  });

  it("words a give with the cast names", () => {
    const demo = load("demo");
    expect(describeScene(demo.scenes[1], demo.cast)).toContain("hands the Story to the Master");
  });
});

describe("fallbackCastDescription", () => {
  const lines = bakery.scenes.map((s) => s.line);
  const item = (id: string) => bakery.cast.find((c) => c.id === id)!;

  it("gives the part, then the look; never quotes the script or starts with the name", () => {
    expect(fallbackCastDescription(rosa, lines)).toBe("In scenes 1 and 3. White apron, grey bun, rolling pin.");
    for (const c of bakery.cast) {
      const d = fallbackCastDescription(c, lines);
      expect(castDescriptionProblems(d, c)).toEqual([]);
    }
  });

  it("describes a prop, a place and a group", () => {
    expect(fallbackCastDescription(item("new-oven"), lines)).toBe("In scene 4. Shiny steel, glass door.");
    expect(fallbackCastDescription(item("bakery"), lines)).toBe("Where scene 1 is set. Bread shelves, flour counter, warm lights.");
    expect(fallbackCastDescription(item("customers"), lines)).toBe("A group of four, in scene 2. Blue coats, woolly hats, shopping bags.");
  });

  it("works with no matching line", () => {
    expect(fallbackCastDescription(rosa, ["Nothing here."])).toBe("Part of the story. White apron, grey bun, rolling pin.");
  });
});

describe("description checks", () => {
  it("rejects quotes, a leading own name and lengths out of range", () => {
    expect(castDescriptionProblems("Has the story and no way to show it. Sixties, grey bun, round glasses.", { id: "founder", name: "The Founder" })).toEqual([]);
    expect(castDescriptionProblems("The founder has a story.", { id: "founder", name: "The Founder" }).join(" ")).toMatch(/own name/);
    expect(castDescriptionProblems('First seen when "A founder has a story."', { id: "founder", name: "The Founder" }).join(" ")).toMatch(/quote/);
    expect(sceneDescriptionProblems("The Founder watches. The Master walks to the desk, draws, and holds the sheet up, proud.")).toEqual([]);
    expect(sceneDescriptionProblems("Short.")).toHaveLength(1);
    expect(sceneDescriptionProblems("One thing. Two things. Three things happen.")).toHaveLength(1);
  });
});
