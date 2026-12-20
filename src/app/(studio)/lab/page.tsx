import { readFile } from "node:fs/promises";
import path from "node:path";
import { Suspense } from "react";
import LabClient, { type LabProject, type LabQuery } from "./LabClient";

/** Reads a recorded project fresh on every request (the fixture is re-recorded while people work). */
async function loadProject(name: string): Promise<LabProject | null> {
  if (!/^[a-z0-9-]+$/i.test(name)) return null;
  try {
    const raw = await readFile(path.join(process.cwd(), "fixtures", name, "project.json"), "utf8");
    const p = JSON.parse(raw) as LabProject;
    return Array.isArray(p.scenes) && Array.isArray(p.cast) ? { id: name, cast: p.cast, scenes: p.scenes } : null;
  } catch {
    return null;
  }
}

export const metadata = { title: "Engine lab" };

async function Lab({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const num = (k: string) => {
    const v = one(k);
    return v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
  };
  const query: LabQuery = {
    cast: one("cast") === "1",
    spec: one("spec"),
    motion: one("motion"),
    scene: one("scene"),
    film: one("film"),
    t: num("t"),
    bones: one("bones") === "1",
    speed: num("speed"),
    amplitude: num("amp"),
    sheet: one("sheet") === "1",
    review: one("review"),
    from: num("from"),
    to: num("to"),
    kit: one("kit") === "1",
    perf: one("perf") === "1",
    hide: one("hide")?.split(",") ?? [],
    live: one("live") === "1",
    split: one("split") === "1",
    wide: one("shot") === "wide",
    time: one("time") || undefined,
    putOn: one("put") || undefined,
    breakProp: one("break") || undefined,
    highlight: one("hl") ? { plane: one("hl")!.split(":")[0], piece: one("hl")!.split(":")[1] || undefined } : undefined,
    look: one("look") === "1" ? 1 : one("look") === "2" ? 2 : undefined,
  };
  const projectName = one("project");
  const project = projectName ? await loadProject(projectName) : null;
  return <LabClient query={query} project={project} />;
}

/**
 * Developer preview for the animation engine (not product UI). Deterministic stills by URL:
 *   /lab?cast=1                                  all sample characters and props
 *   /lab?spec=founder&motion=wave&t=0.6&bones=1  one character, one motion, one time
 *   /lab?film=sample&t=4.2                       the sample film at film time t
 *   /lab?scene=demo&t=2.5                        the demo scene
 *   /lab?project=demo&sheet=1                    contact sheet of fixtures/demo/project.json (4 frames a scene)
 *   /lab?project=demo&scene=<id>&t=<s>           one frame of a recorded scene
 *   /lab?film=sample&sheet=1                     contact sheet of the sample film
 *   /lab?review=give                             12-frame motion review strip (see engine/scenes/review.ts)
 *   /lab?film=sample&from=6.8&to=7.35            12 film frames across a window (scene boundaries)
 *   /lab?project=demo&from=5&to=5.55             the same for a recorded project
 *   /lab?kit=1                                   kit v2 sheet: every hair, top, face option, emotion, hand
 *   /lab?look=1&t=2.4                            style-frame scene (place, cast, fore row); look=2 outdoors
 *   /lab?project=bakery&scene=scene-3&break=old-oven&t=1.9   try the prop motion "break" (1 s to 2.6 s)
 *   /lab?project=bakery&scene=scene-1&t=2&hl=wall:window      the picked-piece mark (plane:piece)
 */
export default function Page(props: PageProps<"/lab">) {
  return (
    <Suspense fallback={null}>
      <Lab searchParams={props.searchParams} />
    </Suspense>
  );
}
