import { t } from "./i18n";
import { save } from "@tauri-apps/plugin-dialog";
import { api } from "./api";
import { booksToCsv } from "./csv";
import type { BookRow, AppInfo } from "../types";

function safeName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
}

export async function exportCsv(books: BookRow[], suggested: string) {
  const path = await save({
    title: t("Esporta CSV"),
    defaultPath: `${safeName(suggested)}.csv`,
    filters: [{ name: "CSV", extensions: ["csv"] }],
  });
  if (!path) return false;
  await api.writeTextFile(path, booksToCsv(books));
  return true;
}

export async function exportPdf(books: BookRow[], suggested: string, settings: AppInfo) {
  const path = await save({
    title: t("Esporta PDF"),
    defaultPath: `${safeName(suggested)}.pdf`,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (!path) return false;

  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(settings.export_title || settings.app_name, 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(t("{0} titoli · esportato dal catalogo locale", books.length), 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [[t("N."), t("Titolo"), t("Autore"), t("Anno"), t("Genere"), "ISBN", t("Collocazione"), t("Q.tà")]],
    body: books.map((b, i) => [
      i + 1,
      b.title,
      b.author || t("N/D"),
      b.year || t("N/D"),
      b.genre || t("N/D"),
      b.isbn || t("N/D"),
      b.location_names || t("N/D"),
      b.total_quantity,
    ]),
    styles: { fontSize: 7.5, cellPadding: 2.2, valign: "middle" },
    headStyles: { fillColor: [18, 72, 92], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [246, 249, 251] },
    margin: { left: 14, right: 14 },
  });

  const bytes = Array.from(new Uint8Array(doc.output("arraybuffer")));
  await api.writeBinaryFile(path, bytes);
  return true;
}
