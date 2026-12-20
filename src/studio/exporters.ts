import type { Project } from "./contract";
import { titleStem } from "./export/naming";

/** The cast as specs: what another tool needs to redraw every character and prop. */
export function charactersJson(project: Project): string {
  return JSON.stringify(
    {
      title: project.title,
      cast: project.cast
        .filter((c) => c.spec)
        .map((c) => ({
          id: c.id,
          name: c.name,
          kind: c.kind,
          features: c.features,
          ...(c.kind === "character" && c.count ? { count: c.count } : {}),
          ...(c.kind === "import" ? { format: c.format, fileName: c.fileName } : {}),
          spec: c.spec,
        })),
    },
    null,
    2,
  );
}

export function downloadText(fileName: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fileStem(project: Project) {
  return titleStem(project.title);
}
