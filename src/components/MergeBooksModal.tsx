import { t } from "../lib/i18n";
import { useEffect, useState } from "react";
import { GitMerge, MapPin } from "lucide-react";
import { api } from "../lib/api";
import { isMissing, mergeFields, mergePlacementPreview } from "../lib/catalog";
import { Modal } from "./Modal";
import type { BookDetail, MergeField } from "../types";

export function MergeBooksModal({ ids, onClose, onMerged }: {
  ids: [number, number] | null;
  onClose: () => void;
  onMerged: (id: number) => Promise<void>;
}) {
  const [books, setBooks] = useState<BookDetail[]>([]);
  const [choices, setChoices] = useState<Record<MergeField, number>>({ title: 0, author: 0, publisher: 0, year: 0, genre: 0, isbn: 0, notes: 0 });
  const [step, setStep] = useState<"compare" | "confirm">("compare");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setBooks([]); setStep("compare"); setError("");
    if (ids) Promise.all(ids.map((id) => api.book(id))).then((data) => {
      if (!active) return;
      setBooks(data);
      setChoices(Object.fromEntries(mergeFields.map(({ key }) => [key, isMissing(data[0][key]) && !isMissing(data[1][key]) ? data[1].id : data[0].id])) as Record<MergeField, number>);
    }).catch((cause) => { if (active) setError(String(cause)); });
    return () => { active = false; };
  }, [ids]);
  const placements = mergePlacementPreview(books);
  const total = placements.reduce((sum, placement) => sum + placement.quantity, 0);
  const run = async () => {
    if (!ids || busy || books.length !== 2) return;
    setBusy(true); setError("");
    try {
      const id = await api.mergeBooks({ first_id: ids[0], second_id: ids[1], choices, expected: books });
      await onMerged(id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  return <Modal open={!!ids} title={step === "compare" ? t("Unisci record — Confronto") : t("Conferma unione record")} onClose={() => { if (!busy) onClose(); }} width="940px">
    {error && <p className="inline-warning" role="alert">{error}</p>}
    {!books.length && !error && <p className="hint">{t("Caricamento dei due record...")}</p>}
    {books.length === 2 && <>
      {step === "compare" ? <>
        <p className="dialog-text">{t("Scegli il valore da conservare per ogni campo. Tutte le collocazioni saranno mantenute; le quantità nella stessa collocazione saranno sommate.")}</p>
        <div className="merge-comparison"><table className="data-table"><thead><tr><th>{t("Campo")}</th><th>Record A · #{books[0].id}</th><th>Record B · #{books[1].id}</th></tr></thead>
          <tbody>{mergeFields.map((field) => <tr key={field.key}><th scope="row">{field.label}</th>{books.map((book, index) => <td key={book.id} className={choices[field.key] === book.id ? "merge-value-selected" : ""}>
            <label className="merge-choice"><input type="radio" name={`merge-${field.key}`} checked={choices[field.key] === book.id} onChange={() => setChoices({ ...choices, [field.key]: book.id })} aria-label={t("{0}: conserva record {1}", field.label, index === 0 ? "A" : "B")} /><span>{isMissing(book[field.key]) ? t("N/D") : book[field.key]}</span></label>
          </td>)}</tr>)}</tbody>
        </table></div>
      </> : <>
        <p className="dialog-text">{t("Il record A (#")}{books[0].id}{t(") conserverà i dati scelti e il record B (#")}{books[1].id}{t(") sarà eliminato. L’unione non può essere annullata.")}</p>
        <dl className="merge-summary">{mergeFields.map((field) => {
          const book = books.find((book) => book.id === choices[field.key])!;
          return <div key={field.key}><dt>{field.label}</dt><dd>{isMissing(book[field.key]) ? t("N/D") : book[field.key]}</dd></div>;
        })}</dl>
      </>}
      <div className="merge-placements"><strong>{t("Collocazioni dopo l’unione ·")} {total} {t("volumi fisici")}</strong>
        {placements.map((placement) => <div className="placement-chip" key={placement.location_id}><MapPin size={14} />{placement.location_name}<b>{placement.quantity}</b></div>)}
      </div>
      <div className="modal-actions"><button className="secondary" disabled={busy} onClick={step === "compare" ? onClose : () => setStep("compare")}>{step === "compare" ? t("Annulla") : t("Torna al confronto")}</button>
        {step === "compare" ? <button className="primary" onClick={() => setStep("confirm")}>{t("Rivedi e conferma")}</button> : <button className="primary" data-management onClick={run} disabled={busy}><GitMerge size={17} />{busy ? t("Unione...") : t("Unisci record")}</button>}
      </div>
    </>}
  </Modal>;
}
