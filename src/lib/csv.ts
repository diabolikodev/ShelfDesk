import { t } from "./i18n";
import type { BookRow, ImportRow } from "../types";

function normalizeHeader(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "").replace(/^sep=.*\r?\n/i, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const candidates = [";", ",", "\t"];
  const delimiter = candidates
    .map((d) => ({ d, count: firstLine.split(d).length }))
    .sort((a, b) => b.count - a.count)[0].d;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field.replace(/\r$/, ""));
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.replace(/\r$/, ""));
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

export function rowsToImport(text: string): { rows: ImportRow[]; headers: string[] } {
  const parsed = parseDelimited(text);
  if (parsed.length < 2) throw new Error(t("Il file non contiene righe da importare."));
  const headers = parsed[0].map((h) => h.trim());
  const normalized = headers.map(normalizeHeader);

  const idx = (...names: string[]) => {
    const wanted = names.map(normalizeHeader);
    return normalized.findIndex((h) => wanted.includes(h));
  };

  const iTitle = idx("Titolo", "Title");
  const iAuthor = idx("Autore", "Author");
  const iPublisher = idx("Editore", "Publisher");
  const iYear = idx("Anno", "Year", "Anno di pubblicazione");
  const iGenre = idx("Genere", "Genre");
  const iIsbn = idx("ISBN");
  const iLibrary = idx("Libreria", "Bookcase");
  const iLocation = idx("Collocazione", "Location", "Posizione");
  const iShelf = idx("Scaffale", "Shelf");
  const iQty = idx("Quantità", "Quantity", "Qty", "Quantita", "Qta");
  const iNotes = idx("Note", "Notes");
  const iNumber = idx("N.", "No.", "N", "Numero");

  if (iTitle < 0) throw new Error(t("Colonna Titolo non trovata."));

  const value = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  const rows = parsed.slice(1).map((r) => {
    const rawYear = value(r, iYear);
    const year = /^\d{4}$/.test(rawYear) ? Number(rawYear) : null;
    const quantity = value(r, iQty);
    const rawQty = quantity ? Number(quantity) : 1;
    let location = value(r, iLibrary >= 0 ? iLibrary : iLocation);
    if (!location && iShelf >= 0) location = value(r, iShelf);
    return {
      number: value(r, iNumber),
      title: value(r, iTitle),
      author: value(r, iAuthor),
      publisher: value(r, iPublisher),
      year,
      genre: value(r, iGenre),
      isbn: value(r, iIsbn),
      location_name: location,
      quantity: Number.isSafeInteger(rawQty) && rawQty > 0 ? rawQty : 0,
      notes: value(r, iNotes),
    } satisfies ImportRow;
  });

  return { rows, headers };
}

function csvCell(value: unknown) {
  const str = value == null ? "" : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

export function booksToCsv(books: BookRow[]) {
  const header = [t("N."), t("Titolo"), t("Autore"), t("Editore"), t("Anno"), t("Genere"), "ISBN", t("Collocazione"), t("Quantità"), t("Note")];
  const lines = books.map((b, index) => [
    index + 1,
    b.title,
    b.author || t("N/D"),
    b.publisher || t("N/D"),
    b.year || t("N/D"),
    b.genre || t("N/D"),
    b.isbn || t("N/D"),
    b.location_names || t("N/D"),
    b.total_quantity,
    b.notes || "",
  ]);
  return "\uFEFF" + [header, ...lines].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
