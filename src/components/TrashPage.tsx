import { t, locale } from "../lib/i18n";
import { useEffect, useState } from "react";
import { ArchiveRestore, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import type { TrashRow } from "../types";
import { Modal } from "./Modal";

export function TrashPage({ refresh, notify }: { refresh: () => Promise<void>; notify: (type: "success" | "error", message: string) => void }) {
  const [rows, setRows] = useState<TrashRow[]>([]);
  const [target, setTarget] = useState<TrashRow | "all" | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => { try { setRows(await api.trash()); } catch (e) { notify("error", String(e)); } };
  useEffect(() => { void load(); }, []);
  const restore = async (id: number) => {
    setBusy(true);
    try { await api.restoreTrash([id]); await load(); await refresh(); notify("success", t("Libro ripristinato nel catalogo.")); }
    catch (e) { notify("error", String(e)); } finally { setBusy(false); }
  };
  const purge = async () => {
    if (!target) return;
    setBusy(true);
    try {
      target === "all" ? await api.emptyTrash(confirmation === t("SVUOTA") ? "SVUOTA" : "") : await api.purgeTrash([target.id]);
      setTarget(null); setConfirmation(""); await load(); await refresh(); notify("success", t("Eliminazione definitiva completata."));
    } catch (e) { notify("error", String(e)); } finally { setBusy(false); }
  };
  return <><div className="page-head"><div><h1>{t("Cestino")}</h1><p>{t("I libri conservano dati, collocazioni e quantità fino all'eliminazione definitiva.")}</p></div><button className="danger-soft" data-management disabled={!rows.length || busy} onClick={() => { setTarget("all"); setConfirmation(""); }}><Trash2 size={18} /> {t("Svuota cestino")}</button></div>
    {rows.length ? <div className="data-table-wrap"><table className="data-table"><thead><tr><th>{t("Titolo")}</th><th>{t("Autore")}</th><th>ISBN</th><th>{t("Eliminato il")}</th><th>{t("Collocazioni / quantità")}</th><th>{t("Azioni")}</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.title}</td><td>{row.author || t("N/D")}</td><td className="mono">{row.isbn || t("N/D")}</td><td>{new Date(row.deleted_at.replace(" ", "T")).toLocaleString(locale)}</td><td>{row.location_names || t("N/D")}<small className="trash-quantity">{row.total_quantity} {t("volumi")}</small></td><td><div className="trash-actions"><button className="ghost" data-management disabled={busy} onClick={() => void restore(row.id)}><ArchiveRestore size={16} /> {t("Ripristina")}</button><button className="danger-soft" data-management disabled={busy} onClick={() => setTarget(row)}><Trash2 size={16} /> {t("Elimina definitivamente")}</button></div></td></tr>)}</tbody></table></div> : <div className="panel empty-state"><Trash2 size={30} /><h3>{t("Il Cestino è vuoto")}</h3><p>{t("I libri eliminati dal catalogo appariranno qui.")}</p></div>}
    <Modal open={!!target} title={target === "all" ? t("Svuota cestino") : t("Elimina definitivamente")} onClose={() => { if (!busy) setTarget(null); }} width="520px"><p className="dialog-text">{target === "all" ? t("Stai per eliminare definitivamente {0} libri e tutte le relative quantità. Verrà creato prima un backup di sicurezza.", rows.length) : t("Eliminare definitivamente \"{0}\" e le relative quantità?", target?.title || "")} {t("Questa operazione non può essere annullata dall'applicazione.")}</p>
      {target === "all" && <label className="field"><span>{t("Scrivi SVUOTA per confermare")}</span><input autoFocus value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></label>}
      <div className="modal-actions"><button className="secondary" disabled={busy} onClick={() => setTarget(null)}>{t("Annulla")}</button><button className="danger" data-management disabled={busy || (target === "all" && confirmation !== t("SVUOTA"))} onClick={() => void purge()}><Trash2 size={17} />{busy ? t("Eliminazione...") : target === "all" ? t("Svuota definitivamente") : t("Conferma eliminazione definitiva")}</button></div>
    </Modal></>;
}
