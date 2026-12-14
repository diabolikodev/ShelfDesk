import { t } from "./i18n";
import type { BookRow, ImportDestination, ImportEntry, ImportSubmission } from "../types";

export function normalizeIsbn(value = "") {
  const raw = value.trim();
  if (!raw || /^(n\/d|nd|n\/a)$/i.test(raw)) return "";
  const clean = raw.replace(/[^\dXx]/g, "");
  return clean.length >= 10 ? clean.toUpperCase() : raw;
}

const matchText = (value = "") => {
  const clean = value.trim().replace(/\s+/g, " ").toLowerCase();
  return /^(n\/d|nd|n\/a)$/.test(clean) ? "" : clean;
};

export function updateImportEntries(entries: ImportEntry[], keys: ReadonlySet<number>, patch: Partial<Omit<ImportEntry, "key">>) {
  return entries.map((entry) => keys.has(entry.key) ? {
    ...entry, ...patch,
    ...(Object.hasOwn(patch, "isbn") ? { action: undefined, copy_book_id: undefined } : {}),
  } : entry);
}

export function planImport(entries: ImportEntry[], books: BookRow[], destination: ImportDestination) {
  const earlier = new Map<string, ImportEntry[]>();
  return entries.map((entry) => {
    const isbn = normalizeIsbn(entry.isbn);
    const matches = isbn ? books.filter((book) => normalizeIsbn(book.isbn || "") === isbn) : [];
    const sessionMatches = isbn ? earlier.get(isbn) || [] : [];
    const possible = !isbn && !!matchText(entry.title) && !!matchText(entry.author) ? books.filter((book) =>
      matchText(book.title) === matchText(entry.title) && matchText(book.author || "") === matchText(entry.author)
    ) : [];
    const possibleSession = !isbn && !!matchText(entry.title) && !!matchText(entry.author) ? entries.filter((other) =>
      other.key < entry.key && other.included && !normalizeIsbn(other.isbn) &&
      matchText(other.title) === matchText(entry.title) && matchText(other.author) === matchText(entry.author)
    ) : [];
    const duplicate = matches.length > 0 || sessionMatches.length > 0;
    const action = duplicate ? entry.action || "skip" : "new";
    const location = destination.mode === "manual" ? destination.location_name : entry.location_name;
    const importing = entry.included && action !== "skip";
    const errors: string[] = [];
    if (importing) {
      if (!entry.title.trim()) errors.push(t("Titolo obbligatorio"));
      if (!location.trim()) errors.push(t("Scegli una collocazione"));
      if (!Number.isSafeInteger(entry.quantity) || entry.quantity < 1) errors.push(t("Quantità: intero maggiore di zero"));
      if (entry.year != null && !Number.isSafeInteger(entry.year)) errors.push(t("Anno non valido"));
      if (action === "copy" && matches.length > 1 && !matches.some((book) => book.id === entry.copy_book_id)) errors.push(t("Scegli il record a cui aggiungere la copia"));
    }
    const submission: ImportSubmission = {
      ...entry, location_name: location.trim(), action,
      duplicate_ids: matches.map((book) => book.id),
      duplicate_row_keys: sessionMatches.map((other) => other.key),
      copy_book_id: action === "copy" && matches.length ? entry.copy_book_id || matches[0].id : undefined,
      copy_row_key: action === "copy" && !matches.length ? sessionMatches[0]?.key : undefined,
    };
    if (importing && action === "new" && isbn) earlier.set(isbn, [...sessionMatches, entry]);
    return { entry, matches, sessionMatches, possible, possibleSession, duplicate, importing, action, location, errors, submission };
  });
}
