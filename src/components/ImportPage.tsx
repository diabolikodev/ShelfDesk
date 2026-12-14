import { t } from "../lib/i18n";
import { useMemo, useState } from "react";
import { Check, Download, FileUp, FolderInput, Plus, Trash2 } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../lib/api";
import { rowsToImport } from "../lib/csv";
import { planImport, updateImportEntries } from "../lib/import";
import { Modal } from "./Modal";
import type { BookRow, ImportAction, ImportDestination, ImportEntry, LocationRow } from "../types";

const pageSize = 25;
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export function ImportPage({ locations, genres, refresh, notify }: {
  locations: LocationRow[];
  genres: string[];
  refresh: () => Promise<void>;
  notify: (type: "success" | "error", message: string) => void;
}) {
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<ImportEntry[]>([]);
  const [catalog, setCatalog] = useState<BookRow[]>([]);
  const [readCount, setReadCount] = useState(0);
  const [destination, setDestination] = useState<ImportDestination>({ mode: "manual", location_name: "" });
  const [stagedLocations, setStagedLocations] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [newLocationOpen, setNewLocationOpen] = useState(false);
  const [newLocation, setNewLocation] = useState("");
  const [bulkLocation, setBulkLocation] = useState("");
  const [bulkGenre, setBulkGenre] = useState("");

  const locationNames = [...locations.map((location) => location.name), ...stagedLocations];
  const plan = useMemo(() => planImport(entries, catalog, destination), [entries, catalog, destination]);
  const importing = plan.filter((row) => row.importing);
  const excluded = readCount - importing.length;
  const removed = readCount - entries.length;
  const volumes = importing.reduce((total, row) => total + row.entry.quantity, 0);
  const duplicateCount = plan.filter((row) => row.duplicate).length;
  const possibleCount = plan.filter((row) => row.possible.length || row.possibleSession.length).length;
  const newLocations = [...new Map(importing.map((row) => [row.location.trim().toLowerCase(), row.location.trim()]))]
    .filter(([key, value]) => value && !locations.some((location) => location.name.toLowerCase() === key))
    .map(([, value]) => value);
  const errors = importing.flatMap((row) => row.errors.map((error) => t("Riga {0}: {1}", row.entry.key + 1, error)));
  const totalPages = Math.max(1, Math.ceil(plan.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const visible = plan.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  const update = (key: number, patch: Partial<Omit<ImportEntry, "key">>) => setEntries((rows) => updateImportEntries(rows, new Set([key]), patch));
  const toggle = (key: number) => setSelected((previous) => {
    const next = new Set(previous);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });
  const updateSelected = (patch: Partial<Omit<ImportEntry, "key">>) => setEntries((rows) => updateImportEntries(rows, selected, patch));

  const pick = async () => {
    setBusy(true);
    try {
      const file = await open({ title: t("Seleziona CSV"), multiple: false, filters: [{ name: "CSV", extensions: ["csv", "txt"] }] });
      if (!file || Array.isArray(file)) return;
      const [text, books] = await Promise.all([api.readTextFile(file), api.books()]);
      const parsed = rowsToImport(text);
      setPath(file); setCatalog(books); setReadCount(parsed.rows.length);
      setEntries(parsed.rows.map((row, key) => ({ ...row, key, included: true })));
      setSelected(new Set()); setPage(0); setStagedLocations([]);
      setDestination({ mode: "manual", location_name: "" });
      setBulkGenre(""); setBulkLocation("");
    } catch (error) { notify("error", errorText(error)); }
    finally { setBusy(false); }
  };

  const addLocation = () => {
    const name = newLocation.trim();
    if (!name) return notify("error", t("Inserisci il nome della collocazione."));
    if (locationNames.some((existing) => existing.toLowerCase() === name.toLowerCase())) return notify("error", t("Esiste già una collocazione con questo nome."));
    setStagedLocations((previous) => [...previous, name]);
    if (destination.mode === "manual") setDestination({ ...destination, location_name: name });
    setBulkLocation(name); setNewLocation(""); setNewLocationOpen(false);
  };

  const run = async () => {
    if (busy || !importing.length || errors.length) return;
    setBusy(true);
    try {
      const count = await api.importBooks(importing.map((row) => row.submission), destination);
      setConfirm(false); setEntries([]); setPath(""); setStagedLocations([]); setSelected(new Set());
      await refresh();
      notify("success", t("{0} libri importati, {1} volumi fisici.", count, volumes));
    } catch (error) { setConfirm(false); notify("error", errorText(error)); }
    finally { setBusy(false); }
  };

  const summary = <dl className="import-recap">
    <div><dt>{t("Righe lette")}</dt><dd>{readCount}</dd></div>
    <div><dt>{t("Record da importare")}</dt><dd>{importing.length}</dd></div>
    <div><dt>{t("Record esclusi")}</dt><dd>{excluded}{removed > 0 && t(" · {0} rimossi", removed)}</dd></div>
    <div><dt>{t("Volumi fisici totali")}</dt><dd>{volumes}</dd></div>
    <div><dt>{t("Destinazione")}</dt><dd>{destination.mode === "manual" ? destination.location_name || t("Da scegliere") : t("Collocazioni indicate nelle righe del CSV")}</dd></div>
    <div><dt>{t("Duplicati ISBN")}</dt><dd>{duplicateCount} · {plan.filter((row) => row.duplicate && row.action === "skip").length} {t("da saltare")}{possibleCount > 0 && t(" · {0} possibili duplicati senza ISBN", possibleCount)}</dd></div>
    <div className="recap-wide"><dt>{t("Nuove collocazioni")}</dt><dd>{newLocations.length ? newLocations.join(", ") : t("Nessuna")}</dd></div>
  </dl>;

  return <>
    <div className="page-head"><div><h1>{t("Importa")}</h1><p>{t("Scegli la destinazione, controlla tutti i libri e conferma l’importazione.")}</p></div></div>
    <div className="panel import-panel">
      <div className="drop-card"><FileUp size={36} /><h2>{t("Importa un catalogo CSV")}</h2>
        <p>{t("Supporta N., Titolo, Autore, Editore, Anno, Genere, ISBN, Libreria, Scaffale, Quantità e Note.")}</p>
        <button className="primary" onClick={pick} disabled={busy}><FolderInput size={18} /> {path ? t("Scegli un altro file") : t("Scegli file")}</button>
      </div>
      {path && <fieldset className="import-session" disabled={busy}>
        <p className="hint">{path.split(/[\\/]/).pop()} · {readCount} {t("righe lette. Le modifiche riguardano solo questa sessione; il CSV originale resta invariato.")}</p>
        <section className="import-destination">
          <div className="section-line"><h2>{t("1. Destinazione")}</h2><button className="ghost" onClick={() => setNewLocationOpen(true)}><Plus size={16} /> {t("Nuova collocazione")}</button></div>
          <label className={`choice ${destination.mode === "manual" ? "selected" : ""}`}>
            <input type="radio" name="import-mode" checked={destination.mode === "manual"} onChange={() => setDestination({ ...destination, mode: "manual" })} />
            <div><strong>{t("Importa tutti in una collocazione")}</strong><span>{t("La destinazione scelta sostituisce Libreria e Scaffale del CSV per tutti i libri.")}</span></div>
          </label>
          {destination.mode === "manual" && <label className="field"><span>{t("Collocazione di destinazione *")}</span>
            <select value={destination.location_name} onChange={(event) => setDestination({ ...destination, location_name: event.target.value })}>
              <option value="">{t("Seleziona una collocazione...")}</option>{locationNames.map((name) => <option key={name} value={name}>{name}{stagedLocations.includes(name) ? t(" (nuova)") : ""}</option>)}
            </select>
          </label>}
          <label className={`choice ${destination.mode === "csv" ? "selected" : ""}`}>
            <input type="radio" name="import-mode" checked={destination.mode === "csv"} onChange={() => setDestination({ ...destination, mode: "csv" })} />
            <div><strong>{t("Usa le collocazioni indicate nel CSV")}</strong><span>{t("Libreria ha la precedenza; Scaffale viene usato solo se Libreria è vuota. Completa le destinazioni mancanti nell’anteprima.")}</span></div>
          </label>
        </section>

        <section className="import-preview">
          <div className="section-line"><h2>{t("2. Anteprima completa")}</h2><span className="hint">{entries.length} {t("righe ·")} {selected.size} {t("selezionate")}</span></div>
          <datalist id="import-genres">{genres.map((genre) => <option key={genre} value={genre} />)}</datalist>
          <datalist id="import-locations">{locationNames.map((name) => <option key={name} value={name} />)}</datalist>
          <div className="import-bulk">
            <label className="bulk-field"><span>{t("Collocazione per la selezione")}</span><select aria-label={t("Collocazione per la selezione")} value={bulkLocation} onChange={(event) => setBulkLocation(event.target.value)} disabled={destination.mode === "manual"}>
              <option value="">{t("Seleziona...")}</option>{locationNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select></label>
            <button className="secondary" disabled={!selected.size || !bulkLocation || destination.mode === "manual"} onClick={() => updateSelected({ location_name: bulkLocation })}>{t("Cambia collocazione")}</button>
            <label className="bulk-field"><span>{t("Genere per la selezione")}</span><input aria-label={t("Genere per la selezione")} list="import-genres" value={bulkGenre} onChange={(event) => setBulkGenre(event.target.value)} /></label>
            <button className="secondary" disabled={!selected.size} onClick={() => updateSelected({ genre: bulkGenre })}>{t("Cambia genere")}</button>
            <button className="secondary" disabled={!selected.size} onClick={() => updateSelected({ included: false })}>{t("Escludi dall’import")}</button>
            <button className="ghost" disabled={!selected.size} onClick={() => updateSelected({ included: true })}>{t("Reincludi")}</button>
          </div>
          <div className="preview-table import-table-wrap">
            <table className="data-table import-table"><thead><tr>
              <th><input type="checkbox" aria-label={t("Seleziona tutte le righe")} checked={entries.length > 0 && selected.size === entries.length} onChange={(event) => setSelected(event.target.checked ? new Set(entries.map((row) => row.key)) : new Set())} /></th>
              <th>{t("Titolo")}</th><th>{t("Autore")}</th><th>{t("Editore")}</th><th>{t("Anno")}</th><th>{t("Genere")}</th><th>ISBN</th><th>{t("Collocazione")}</th><th>{t("Quantità")}</th><th>{t("Controlli e azioni")}</th>
            </tr></thead><tbody>{visible.map((row) => <tr key={row.entry.key} className={!row.entry.included ? "import-excluded" : row.errors.length ? "import-invalid" : ""}>
              <td><input type="checkbox" aria-label={t("Seleziona riga {0}", row.entry.key + 1)} checked={selected.has(row.entry.key)} onChange={() => toggle(row.entry.key)} /></td>
              <td><input aria-label={t("Titolo riga {0}", row.entry.key + 1)} value={row.entry.title} onChange={(event) => update(row.entry.key, { title: event.target.value })} /></td>
              <td><input aria-label={t("Autore riga {0}", row.entry.key + 1)} value={row.entry.author || ""} onChange={(event) => update(row.entry.key, { author: event.target.value })} /></td>
              <td><input aria-label={t("Editore riga {0}", row.entry.key + 1)} value={row.entry.publisher || ""} onChange={(event) => update(row.entry.key, { publisher: event.target.value })} /></td>
              <td><input type="number" step="1" aria-label={t("Anno riga {0}", row.entry.key + 1)} value={row.entry.year ?? ""} onChange={(event) => update(row.entry.key, { year: event.target.value ? Number(event.target.value) : null })} /></td>
              <td><input list="import-genres" aria-label={t("Genere riga {0}", row.entry.key + 1)} value={row.entry.genre || ""} onChange={(event) => update(row.entry.key, { genre: event.target.value })} /></td>
              <td><input aria-label={t("ISBN riga {0}", row.entry.key + 1)} value={row.entry.isbn || ""} onChange={(event) => update(row.entry.key, { isbn: event.target.value })} /></td>
              <td><input list="import-locations" aria-label={t("Collocazione riga {0}", row.entry.key + 1)} value={row.location} disabled={destination.mode === "manual"} onChange={(event) => update(row.entry.key, { location_name: event.target.value })} /></td>
              <td><input type="number" min="1" step="1" aria-label={t("Quantità riga {0}", row.entry.key + 1)} value={row.entry.quantity || ""} onChange={(event) => update(row.entry.key, { quantity: Number(event.target.value) })} /></td>
              <td className="import-row-actions">
                {row.duplicate && <div className="duplicate-warning"><strong>{t("Libro già presente")}</strong>
                  {row.matches.map((book) => <p key={book.id}>{book.title}<br />ISBN: {book.isbn}<br />{t("Collocazioni:")} {book.location_names || t("Nessuna")} {t("· Quantità:")} {book.total_quantity}</p>)}
                  {row.sessionMatches.map((other) => <p key={other.key}>{other.title} · ISBN: {other.isbn}<br />{t("Riga")} {other.key + 1} {t("di questa sessione ·")} {destination.mode === "manual" ? destination.location_name : other.location_name} {t("· Quantità:")} {other.quantity}</p>)}
                  <select aria-label={t("Azione duplicato riga {0}", row.entry.key + 1)} value={row.action} onChange={(event) => update(row.entry.key, { action: event.target.value as ImportAction })}>
                    <option value="skip">{t("Salta")}</option><option value="copy">{t("Aggiungi copia")}</option><option value="new">{t("Importa come nuovo record")}</option>
                  </select>
                  {row.action === "copy" && <p>{t("Vengono aggiunte le quantità nella destinazione scelta, conservando i dati bibliografici del record esistente.")}</p>}
                  {row.action === "copy" && row.matches.length > 1 && <select aria-label={t("Record per copia riga {0}", row.entry.key + 1)} value={row.entry.copy_book_id || ""} onChange={(event) => update(row.entry.key, { copy_book_id: Number(event.target.value) })}>
                    <option value="">{t("Scegli il record...")}</option>{row.matches.map((book) => <option key={book.id} value={book.id}>#{book.id} · {book.title} · {book.location_names}</option>)}
                  </select>}
                </div>}
                {(row.possible.length > 0 || row.possibleSession.length > 0) && <div className="possible-duplicate"><strong>{t("Possibile duplicato")}</strong><p>{t("Titolo e autore coincidono; la riga resta importabile.")}</p></div>}
                {row.errors.length > 0 && <p className="danger-text">{row.errors.join(" · ")}</p>}
                <div className="row-buttons"><button className="ghost" onClick={() => update(row.entry.key, { included: !row.entry.included })}>{row.entry.included ? t("Escludi") : t("Reincludi")}</button>
                  <button className="icon-button danger-text" aria-label={t("Rimuovi riga {0} dalla sessione", row.entry.key + 1)} onClick={() => { setEntries((rows) => rows.filter((entry) => entry.key !== row.entry.key)); setSelected((previous) => { const next = new Set(previous); next.delete(row.entry.key); return next; }); }}><Trash2 size={17} /></button>
                </div>
              </td>
            </tr>)}</tbody></table>
          </div>
          {!entries.length && <p className="hint">{t("Tutte le righe sono state rimosse dalla sessione. Scegli nuovamente il file per ricominciare.")}</p>}
          <div className="import-pagination"><span>{t("Pagina")} {currentPage + 1} {t("di")} {totalPages} · {entries.length} {t("righe")}</span><div>
            <button className="secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>{t("Precedente")}</button>
            <button className="secondary" disabled={currentPage + 1 >= totalPages} onClick={() => setPage(currentPage + 1)}>{t("Successiva")}</button>
          </div></div>
        </section>
        <section className="import-preview"><h2>{t("3. Riepilogo")}</h2>{summary}
          {errors.length > 0 && <p className="inline-warning">{t("Correggi i campi evidenziati oppure escludi le righe incomplete prima di continuare.")}</p>}
          <div className="import-footer"><p>{t("Le nuove collocazioni saranno create insieme ai libri dopo la conferma.")}</p>
            <button className="primary" disabled={!importing.length || !!errors.length} data-management onClick={() => setConfirm(true)}><Check size={18} /> {t("Rivedi e conferma")}</button>
          </div>
        </section>
      </fieldset>}
    </div>
    <Modal open={confirm} title={t("Conferma importazione")} onClose={() => { if (!busy) setConfirm(false); }} width="740px">
      {summary}<p className="hint">{t("I libri e le collocazioni saranno salvati insieme. In caso di errore l’intera importazione sarà annullata.")}</p>
      <div className="modal-actions"><button className="secondary" disabled={busy} onClick={() => setConfirm(false)}>{t("Torna all’anteprima")}</button>
        <button className="primary" disabled={busy || !importing.length || !!errors.length} data-management onClick={run}><Download size={18} /> {busy ? t("Importazione...") : t("Importa {0} libri", importing.length)}</button>
      </div>
    </Modal>
    <Modal open={newLocationOpen} title={t("Nuova collocazione")} onClose={() => setNewLocationOpen(false)} width="500px">
      <label className="field"><span>{t("Nome *")}</span><input value={newLocation} onChange={(event) => setNewLocation(event.target.value)} placeholder={t("Nome della collocazione")} /></label>
      <p className="hint">{t("Verrà creata solo alla conferma, se usata dai libri da importare.")}</p>
      <div className="modal-actions"><button className="secondary" onClick={() => setNewLocationOpen(false)}>{t("Annulla")}</button><button className="primary" onClick={addLocation}><Plus size={17} /> {t("Aggiungi alla sessione")}</button></div>
    </Modal>
  </>;
}
