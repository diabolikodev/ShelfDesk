import { t, locale } from "./i18n";
import type { BookDetail, BookRow, CatalogFilters, CatalogSort, LocationRow, MergeField } from "../types";
import { normalizeGenre } from "./genres";
import { normalizeIsbn } from "./import";

export function emptyCatalogFilters(): CatalogFilters {
  return { locationId: null, genre: "", isbnState: "", author: "", publisher: "", yearFrom: null, yearTo: null,
    includeUnknownYear: true, quantity: "", missing: [], notes: "" };
}

export function isMissing(value: string | number | null | undefined) {
  return value == null || (typeof value === "string" && /^(?:n\/d|nd|n\/a)?$/i.test(value.trim()));
}

const text = (value: string | null | undefined) => (value || "").trim().replace(/\s+/g, " ").toLowerCase();
const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });

export function filterCatalog(books: BookRow[], query: string, filters: CatalogFilters, sort: CatalogSort) {
  const needle = text(query);
  const author = text(filters.author);
  const publisher = text(filters.publisher);
  const genre = normalizeGenre(filters.genre);
  const rows = books.filter((book) => {
    if (needle && ![book.title, book.author, book.publisher, book.isbn].some((value) => text(value).includes(needle)) &&
      !(normalizeIsbn(query) && normalizeIsbn(book.isbn || "").includes(normalizeIsbn(query)))) return false;
    if (filters.locationId != null && !book.location_ids.includes(filters.locationId)) return false;
    const bookGenre = normalizeGenre(book.genre || "");
    if (genre && bookGenre !== genre && !bookGenre.startsWith(`${genre} / `)) return false;
    if (filters.isbnState === "missing" && !isMissing(book.isbn)) return false;
    if (filters.isbnState === "present" && isMissing(book.isbn)) return false;
    if (author && !text(book.author).includes(author)) return false;
    if (publisher && !text(book.publisher).includes(publisher)) return false;
    if (book.year == null) {
      if (!filters.includeUnknownYear) return false;
    } else {
      if (filters.yearFrom != null && book.year < filters.yearFrom) return false;
      if (filters.yearTo != null && book.year > filters.yearTo) return false;
    }
    if (filters.quantity === "one" && book.total_quantity !== 1) return false;
    if (filters.quantity === "multiple" && book.total_quantity <= 1) return false;
    if (filters.missing.some((field) => !isMissing(book[field]))) return false;
    if (filters.notes === "with" && isMissing(book.notes)) return false;
    if (filters.notes === "without" && !isMissing(book.notes)) return false;
    return true;
  });
  const compareText = (a: string | null, b: string | null, direction: number) => {
    const missingA = isMissing(a), missingB = isMissing(b);
    if (missingA !== missingB) return missingA ? 1 : -1;
    return direction * collator.compare(a || "", b || "");
  };
  rows.sort((a, b) => {
    let result = 0;
    switch (sort) {
      case "title_asc": result = collator.compare(a.title, b.title); break;
      case "title_desc": result = collator.compare(b.title, a.title); break;
      case "author_asc": result = compareText(a.author, b.author, 1); break;
      case "author_desc": result = compareText(a.author, b.author, -1); break;
      case "year_asc": case "year_desc":
        result = a.year == null ? (b.year == null ? 0 : 1) : b.year == null ? -1 : (sort === "year_asc" ? a.year - b.year : b.year - a.year);
        break;
      case "quantity_asc": result = a.total_quantity - b.total_quantity; break;
      case "quantity_desc": result = b.total_quantity - a.total_quantity; break;
      case "recent": result = b.created_at.localeCompare(a.created_at) || b.id - a.id; break;
    }
    return result || a.id - b.id;
  });
  return rows;
}

export function catalogFacets(books: BookRow[]) {
  const values = (field: "author" | "publisher") => [...new Map(books.filter((book) => !isMissing(book[field]))
    .map((book) => [text(book[field]), book[field]!.trim()])).values()].sort(collator.compare);
  const genreCounts = new Map<string, number>();
  for (const book of books) {
    if (isMissing(book.genre)) continue;
    const parts = normalizeGenre(book.genre!).split(" / ");
    parts.forEach((_, index) => {
      const path = parts.slice(0, index + 1).join(" / ");
      genreCounts.set(path, (genreCounts.get(path) || 0) + 1);
    });
  }
  return { authors: values("author"), publishers: values("publisher"), genreCounts };
}

export function possibleDuplicateIds(books: BookRow[]) {
  const groups = new Map<string, number[]>();
  for (const book of books) {
    const isbn = normalizeIsbn(book.isbn || "");
    const keys = isbn ? [`isbn:${isbn}`] : [];
    if (!isMissing(book.title) && !isMissing(book.author)) keys.push(`text:${JSON.stringify([text(book.title), text(book.author)])}`);
    for (const key of keys) groups.set(key, [...(groups.get(key) || []), book.id]);
  }
  return new Set([...groups.values()].filter((ids) => ids.length > 1).flat());
}

export function catalogChips(filters: CatalogFilters, locations: LocationRow[]) {
  const chips: Array<{ key: string; label: string; clear: Partial<CatalogFilters> }> = [];
  if (filters.locationId != null) chips.push({ key: "location", label: locations.find((location) => location.id === filters.locationId)?.name || t("Collocazione"), clear: { locationId: null } });
  if (filters.genre) chips.push({ key: "genre", label: filters.genre, clear: { genre: "" } });
  if (filters.isbnState) chips.push({ key: "isbn", label: filters.isbnState === "missing" ? t("ISBN mancante") : t("ISBN presente"), clear: { isbnState: "" } });
  if (filters.author.trim()) chips.push({ key: "author", label: t("Autore: {0}", filters.author.trim()), clear: { author: "" } });
  if (filters.publisher.trim()) chips.push({ key: "publisher", label: t("Editore: {0}", filters.publisher.trim()), clear: { publisher: "" } });
  if (filters.yearFrom != null || filters.yearTo != null) chips.push({ key: "year", label: t("Anno: {0}–{1}", filters.yearFrom ?? "…", filters.yearTo ?? "…"), clear: { yearFrom: null, yearTo: null } });
  if (!filters.includeUnknownYear) chips.push({ key: "unknown-year", label: t("Anno: escludi N/D"), clear: { includeUnknownYear: true } });
  if (filters.quantity) chips.push({ key: "quantity", label: filters.quantity === "one" ? t("1 copia") : t("Più copie"), clear: { quantity: "" } });
  const names = { author: t("Autore"), year: t("Anno"), publisher: t("Editore"), genre: t("Genere") };
  for (const field of filters.missing) chips.push({ key: `missing-${field}`, label: t("{0} mancante", names[field]), clear: { missing: filters.missing.filter((value) => value !== field) } });
  if (filters.notes) chips.push({ key: "notes", label: filters.notes === "with" ? t("Con note") : t("Senza note"), clear: { notes: "" } });
  return chips;
}

export const mergeFields: Array<{ key: MergeField; label: string }> = [
  { key: "title", label: t("Titolo") }, { key: "author", label: t("Autore") }, { key: "publisher", label: t("Editore") },
  { key: "year", label: t("Anno") }, { key: "genre", label: t("Genere") }, { key: "isbn", label: "ISBN" }, { key: "notes", label: t("Note") },
];

export function mergePlacementPreview(books: BookDetail[]) {
  const placements = new Map<number, BookDetail["placements"][number]>();
  for (const book of books) for (const placement of book.placements) {
    const previous = placements.get(placement.location_id);
    placements.set(placement.location_id, { ...placement, quantity: (previous?.quantity || 0) + placement.quantity });
  }
  return [...placements.values()].sort((a, b) => collator.compare(a.location_name, b.location_name));
}
