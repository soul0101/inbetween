/** File names from the project title: lower case, ASCII, hyphenated, never empty. */
export function titleStem(title: string | undefined | null, fallback = "film"): string {
  const stem = (title ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return stem || fallback;
}

export function exportFileName(title: string | undefined | null, ext: string, suffix?: string): string {
  return `${titleStem(title)}${suffix ? `-${suffix}` : ""}.${ext.replace(/^\./, "")}`;
}
