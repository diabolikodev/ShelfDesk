import { locale } from "./i18n";
export function normalizeGenre(value: string) {
  return value.split("/").map((part) => part.trim().toLowerCase()).join(" / ");
}

export function genreOptions(genres: string[]) {
  const nodes = new Map<string, { value: string; label: string; depth: number }>();
  for (const genre of genres) {
    const parts = genre.split("/").map((part) => part.trim());
    for (let index = 0; index < parts.length; index++) {
      const value = parts.slice(0, index + 1).join(" / ");
      const key = normalizeGenre(value);
      if (value && !nodes.has(key)) nodes.set(key, { value, label: parts[index], depth: index });
    }
  }
  return [...nodes.entries()].sort(([a], [b]) => a.localeCompare(b, locale)).map(([, node]) => node);
}
