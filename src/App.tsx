import { t, locale, activityText, language, setLanguage } from "./lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArchiveRestore,
  ArrowRight,
  BookOpen,
  BookCopy,
  Check,
  ChevronRight,
  CircleHelp,
  DatabaseBackup,
  Download,
  FileDown,
  FileUp,
  FolderInput,
  Globe,
  GitMerge,
  Home,
  Info,
  Library,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { open as openExternal } from "@tauri-apps/plugin-shell";
import { api } from "./lib/api";
import { catalogChips, emptyCatalogFilters, filterCatalog, possibleDuplicateIds } from "./lib/catalog";
import { exportCsv, exportPdf } from "./lib/export";
import { Modal } from "./components/Modal";
import { ImportPage } from "./components/ImportPage";
import { CatalogFilters } from "./components/CatalogFilters";
import { MergeBooksModal } from "./components/MergeBooksModal";
import { ManagementProvider, ManagementIndicator, SecuritySection, useManagement } from "./components/Management";
import { TrashPage } from "./components/TrashPage";
import type { Activity } from "./types";
import { Toast, type ToastState } from "./components/Toast";
import type {
  BookDetail,
  BookInput,
  BookRow,
  LocationRow,
  PageKey,
  AppInfo,
  Stats,
  CatalogSort,
} from "./types";

const emptyStats: Stats = { titles: 0, volumes: 0, locations: 0, isbn_present: 0 };
const appInfo: AppInfo = {
  app_name: "ShelfDesk",
  organization_name: t("La mia biblioteca"),
  library_name: t("Biblioteca"),
  developer_name: "Diaboliko",
  developer_site: "https://diaboliko.dev",
  export_title: "ShelfDesk",
};

const nav: Array<{ key: PageKey; label: string; icon: typeof Home }> = [
  { key: "home", label: "Home", icon: Home },
  { key: "catalog", label: t("Catalogo"), icon: BookCopy },
  { key: "locations", label: t("Collocazioni"), icon: MapPin },
  { key: "import", label: t("Importa"), icon: FolderInput },
  { key: "export", label: t("Esporta"), icon: FileDown },
  { key: "backup", label: "Backup", icon: DatabaseBackup },
  { key: "trash", label: t("Cestino"), icon: Trash2 },
  { key: "about", label: t("Informazioni"), icon: Info },
];

function niceError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function formatDate(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function EmptyState({ title, text, actions }: { title: string; text: string; actions?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><BookOpen size={26} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  );
}

function StatCard({ icon, label, value, hint }: { icon: ReactNode; label: string; value: number; hint: string }) {
  return (
    <div className="stat-card">
      <div className="stat-icon">{icon}</div>
      <div><span>{label}</span><strong>{value.toLocaleString(locale)}</strong><small>{hint}</small></div>
    </div>
  );
}

export default function App() {
  return <ManagementProvider><AppContent /></ManagementProvider>;
}

function AppContent() {
  const management = useManagement();
  const [page, setPage] = useState<PageKey>("home");
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [recent, setRecent] = useState<BookRow[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const settings = appInfo;
  const [genres, setGenres] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastState>(null);
  const [globalQuery, setGlobalQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const notify = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    window.setTimeout(() => setToast(null), 4200);
  };

  const refreshCore = useCallback(async () => {
    try {
      const [s, l, r, g, a] = await Promise.all([api.stats(), api.locations(), api.recentBooks(5), api.genres(), api.activity()]);
      setStats(s); setLocations(l); setRecent(r); setGenres(g); setActivities(a);
    } catch (e) {
      notify("error", t("Errore database: {0}", niceError(e)));
    }
  }, []);

  useEffect(() => { refreshCore(); }, [refreshCore]);
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault(); setPage("catalog"); searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const goSearch = () => { setPage("catalog"); };

  return (
    <div className={`app-shell ${management.status.unlocked ? "management-unlocked" : "consultation"}`} onClickCapture={management.guardClick}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><BookOpen size={25} /></div>
          <div><strong>{settings.app_name}</strong><span>{t("Catalogo libri")}</span></div>
        </div>
        <nav>
          {nav.map(({ key, label, icon: Icon }) => (
            <button key={key} className={page === key ? "active" : ""} onClick={() => setPage(key)}>
              <Icon size={19} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <button className="sidebar-foot" onClick={() => setPage("about")} aria-label={t("Informazioni — Sviluppato da Diaboliko v1.0.0")}>
          <img className="sidebar-developer-logo" src="/assets/diaboliko-logo.png" alt="" width={26} height={26} aria-hidden="true" />
          <div className="sidebar-developer-copy">
            <div className="dev-sign">{t("Sviluppato da")} <strong>{settings.developer_name || "Diaboliko"}</strong></div>
            <span>v1.0.0</span>
          </div>
        </button>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="global-search">
            <Search size={18} />
            <input
              ref={searchRef}
              value={globalQuery}
              onChange={(e) => { setGlobalQuery(e.target.value); setPage("catalog"); }}
              onFocus={goSearch}
              placeholder={t("Cerca titolo, autore, ISBN o editore...")}
              aria-label={t("Ricerca nel catalogo")}
            />
            {globalQuery && <button className="icon-button" aria-label={t("Cancella ricerca")} onClick={() => { setGlobalQuery(""); setPage("catalog"); searchRef.current?.focus(); }}><X size={16} /></button>}
            <kbd>Ctrl + K</kbd>
          </div>
          <div className="header-status"><ManagementIndicator /><div className="org-chip"><Library size={20} /><div><small>{t("Archivio locale")}</small><strong>{settings.organization_name}</strong></div></div></div>
        </header>

        <section className={`content ${page === "catalog" ? "catalog-content" : ""}`}>
          {page === "home" && <><HomePage stats={stats} locations={locations} recent={recent} settings={settings} setPage={setPage} /><section className="panel activity-panel"><div className="panel-head"><div><h2>{t("Attività recenti")}</h2><p>{t("Le ultime operazioni sul catalogo.")}</p></div></div>{activities.length ? <ul className="activity-list">{activities.map((activity) => <li key={activity.id}><time>{formatDate(activity.timestamp.replace(" ", "T"))}</time><span>{activityText(activity.description)}</span></li>)}</ul> : <p className="hint">{t("Nessuna attività registrata.")}</p>}</section></>}
          {page === "catalog" && <CatalogPage query={globalQuery} locations={locations} genres={genres} settings={settings} refreshCore={refreshCore} notify={notify} />}
          {page === "locations" && <LocationsPage locations={locations} refresh={refreshCore} notify={notify} />}
          {page === "import" && <ImportPage locations={locations} genres={genres} refresh={refreshCore} notify={notify} />}
          {page === "export" && <ExportPage locations={locations} settings={settings} notify={notify} />}
          {page === "backup" && <BackupPage refresh={refreshCore} notify={notify} />}
          {page === "trash" && <TrashPage refresh={refreshCore} notify={notify} />}
          {page === "about" && <AboutPage notify={notify} />}
        </section>
      </main>
      <Toast toast={toast} clear={() => setToast(null)} />
    </div>
  );
}

function HomePage({ stats, locations, recent, settings, setPage }: { stats: Stats; locations: LocationRow[]; recent: BookRow[]; settings: AppInfo; setPage: (p: PageKey) => void }) {
  return (
    <>
      <div className="hero">
        <div><span className="eyebrow">{t("BENVENUTO")}</span><h1>{settings.app_name}</h1><p>{t("Trova i tuoi libri e controlla quante copie hai in ogni collocazione.")}</p></div>
        <div className="hero-art"><BookOpen size={80} /></div>
      </div>
      <div className="stats-grid">
        <StatCard icon={<BookOpen size={22} />} label={t("Titoli catalogati")} value={stats.titles} hint={t("Record bibliografici")} />
        <StatCard icon={<BookCopy size={22} />} label={t("Volumi fisici")} value={stats.volumes} hint={t("Somma delle quantità")} />
        <StatCard icon={<MapPin size={22} />} label={t("Collocazioni")} value={stats.locations} hint={t("Posizioni configurate")} />
        <StatCard icon={<ArchiveRestore size={22} />} label={t("ISBN presenti")} value={stats.isbn_present} hint={t("Titoli con ISBN")} />
      </div>
      <div className="home-grid">
        <div className="panel span-2">
          <div className="panel-head"><div><h2>{t("Collocazioni")}</h2><p>{t("Organizza i libri senza vincoli su nomi o struttura.")}</p></div><button className="ghost" onClick={() => setPage("locations")}>{t("Vedi tutte")} <ArrowRight size={16} /></button></div>
          {locations.length === 0 ? (
            <EmptyState title={t("Nessuna collocazione creata")} text={t("Crea la prima collocazione oppure importala automaticamente da un CSV.")} actions={<button className="primary" onClick={() => setPage("locations")}><Plus size={17} /> {t("Nuova collocazione")}</button>} />
          ) : (
            <div className="location-grid compact">
              {locations.slice(0, 6).map((l) => <button className="location-card" key={l.id} onClick={() => setPage("catalog")}><div className="location-icon"><Library size={20} /></div><div><strong>{l.name}</strong><span>{l.volume_count} {t("volumi")}</span><small>{l.book_count} {t("titoli")}</small></div><ChevronRight size={18} /></button>)}
            </div>
          )}
        </div>
        <div className="panel quick-panel">
          <div className="panel-head"><div><h2>{t("Azioni rapide")}</h2><p>{t("Operazioni più comuni.")}</p></div></div>
          <button className="quick primary" data-management onClick={() => setPage("catalog")}><Plus size={19} /> {t("Nuovo libro")} <ChevronRight size={18} /></button>
          <button className="quick" data-management onClick={() => setPage("import")}><Download size={19} /> {t("Importa CSV")} <ChevronRight size={18} /></button>
          <button className="quick" onClick={() => setPage("export")}><Upload size={19} /> {t("Esporta catalogo")} <ChevronRight size={18} /></button>
        </div>
        <div className="panel span-2">
          <div className="panel-head"><div><h2>{t("Ultimi libri inseriti")}</h2><p>{t("Le aggiunte più recenti al database.")}</p></div><button className="ghost" onClick={() => setPage("catalog")}>{t("Vedi tutti")} <ArrowRight size={16} /></button></div>
          {recent.length === 0 ? <EmptyState title={t("Catalogo ancora vuoto")} text={t("Aggiungi manualmente il primo libro oppure importa il catalogo CSV.")} /> : <BookTableMini books={recent} />}
        </div>
        <div className="panel support-card"><CircleHelp size={27} /><h3>{t("Supporto applicazione")}</h3><p>{t("In caso di problemi tecnici puoi trovare i riferimenti dello sviluppatore nella sezione Informazioni.")}</p><button className="ghost" onClick={() => setPage("about")}>{t("Apri informazioni")} <ArrowRight size={16} /></button></div>
      </div>
    </>
  );
}

function BookTableMini({ books }: { books: BookRow[] }) {
  return <div className="mini-table"><div className="mini-head"><span>{t("Titolo")}</span><span>{t("Autore")}</span><span>{t("Collocazione")}</span><span>ISBN</span><span>{t("Inserimento")}</span></div>{books.map((b) => <div className="mini-row" key={b.id}><strong>{b.title}</strong><span>{b.author || t("N/D")}</span><span>{b.location_names || t("N/D")}</span><span>{b.isbn || t("N/D")}</span><span>{formatDate(b.created_at)}</span></div>)}</div>;
}

function CatalogPage({ query, locations, genres, settings, refreshCore, notify }: { query: string; locations: LocationRow[]; genres: string[]; settings: AppInfo; refreshCore: () => Promise<void>; notify: (t: "success" | "error", m: string) => void }) {
  const [allBooks, setAllBooks] = useState<BookRow[]>([]);
  const [filters, setFilters] = useState(emptyCatalogFilters);
  const [sort, setSort] = useState<CatalogSort>("title_asc");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detail, setDetail] = useState<BookDetail | null>(null);
  const [bookModal, setBookModal] = useState<{ open: boolean; edit?: BookDetail }>({ open: false });
  const [moveOpen, setMoveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [mergeIds, setMergeIds] = useState<[number, number] | null>(null);
  const catalogRequest = useRef(0);
  const detailRequest = useRef(0);

  const load = useCallback(async () => {
    const request = ++catalogRequest.current;
    try {
      const data = await api.books();
      if (request !== catalogRequest.current) return;
      setAllBooks(data);
      const ids = new Set(data.map((book) => book.id));
      setSelected((previous) => new Set([...previous].filter((id) => ids.has(id))));
      setDetail((previous) => previous && ids.has(previous.id) ? previous : null);
    } catch (e) { if (request === catalogRequest.current) notify("error", niceError(e)); }
    finally { if (request === catalogRequest.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(); return () => { catalogRequest.current++; detailRequest.current++; }; }, [load]);

  const books = useMemo(() => filterCatalog(allBooks, query, filters, sort), [allBooks, query, filters, sort]);
  const duplicateIds = useMemo(() => possibleDuplicateIds(allBooks), [allBooks]);
  const volumes = books.reduce((total, book) => total + book.total_quantity, 0);
  const hasFilters = catalogChips(filters, locations).length > 0;
  const selectOne = async (id: number) => {
    const request = ++detailRequest.current;
    try { const data = await api.book(id); if (request === detailRequest.current) setDetail(data); }
    catch (e) { if (request === detailRequest.current) notify("error", niceError(e)); }
  };
  const toggle = (id: number) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectedBooks = allBooks.filter((b) => selected.has(b.id));
  const hiddenSelectionCount = selectedBooks.filter((book) => !books.some((visible) => visible.id === book.id)).length;
  const reloadAll = async () => { await load(); await refreshCore(); if (detail) { try { await selectOne(detail.id); } catch { setDetail(null); } } };
  const toggleAll = (checked: boolean) => setSelected((previous) => {
    const next = new Set(previous);
    books.forEach((book) => { if (checked) next.add(book.id); else next.delete(book.id); });
    return next;
  });
  const exportSelected = async (format: "csv" | "pdf") => {
    try {
      const name = t("Catalogo_{0}_libri", selectedBooks.length);
      const ok = format === "csv" ? await exportCsv(selectedBooks, name) : await exportPdf(selectedBooks, name, settings);
      if (ok) notify("success", t("{0} esportato.", format.toUpperCase()));
    } catch (e) { notify("error", niceError(e)); }
  };

  const doDelete = async () => { try { await api.deleteBooks(Array.from(selected)); detailRequest.current++; setSelected(new Set()); setDetail(null); setDeleteOpen(false); await load(); await refreshCore(); notify("success", t("Libri spostati nel Cestino.")); } catch (e) { notify("error", niceError(e)); } };

  return (
    <div className="catalog-layout">
      <div className="catalog-main">
        <div className="page-head"><div><h1>{t("Catalogo")}</h1><p>{t("Cerca e organizza i libri della tua biblioteca.")}</p></div><button className="primary" data-management onClick={() => setBookModal({ open: true })}><Plus size={18} /> {t("Nuovo libro")}</button></div>
        <CatalogFilters filters={filters} onChange={setFilters} sort={sort} onSort={setSort} locations={locations} genres={genres} books={allBooks} />
        <div className="table-actions"><span aria-live="polite">{books.length} {t("titoli trovati ·")} {volumes} {t("volumi fisici")}</span>
          {selected.size > 0 && <strong className="selection-count">{selected.size} {selected.size === 1 ? t("selezionato") : t("selezionati")}{hiddenSelectionCount > 0 && <small> · {hiddenSelectionCount} {t("fuori dai risultati")}</small>}</strong>}
          <div>{selected.size > 0 && <><button className="ghost" onClick={() => exportSelected("csv")}><FileDown size={16} /> CSV</button><button className="ghost" onClick={() => exportSelected("pdf")}><FileUp size={16} /> PDF</button><button className="ghost" data-management onClick={() => setMoveOpen(true)}><MapPin size={16} /> {t("Sposta")}</button><button className="ghost" disabled={selected.size !== 2} data-management onClick={() => setMergeIds(Array.from(selected) as [number, number])} title={t("Seleziona esattamente 2 record")}><GitMerge size={16} /> {t("Unisci record")}</button><button className="danger-soft" data-management onClick={() => setDeleteOpen(true)}><Trash2 size={16} /> {t("Elimina")}</button></>}</div>
        </div>
        {loading ? <p className="hint" role="status">{t("Caricamento del catalogo...")}</p> : books.length === 0 ? <EmptyState title={query.trim() || hasFilters ? t("Nessun risultato") : t("Nessun libro nel catalogo")} text={query.trim() || hasFilters ? t("Modifica la ricerca nell’header oppure rimuovi i filtri attivi.") : t("Aggiungi manualmente il primo libro oppure importa un catalogo CSV.")} actions={!(query.trim() || hasFilters) && <button className="primary" data-management onClick={() => setBookModal({ open: true })}><Plus size={17} /> {t("Nuovo libro")}</button>} /> : (
          <div className="data-table-wrap catalog-table-wrap"><table className="data-table"><thead><tr><th><input type="checkbox" aria-label={t("Seleziona tutti i risultati")} checked={books.length > 0 && books.every((book) => selected.has(book.id))} onChange={(e) => toggleAll(e.target.checked)} /></th><th>{t("Titolo")}</th><th>{t("Autore")}</th><th>{t("Anno")}</th><th>{t("Genere")}</th><th>{t("Collocazione")}</th><th>{t("Q.tà")}</th><th>ISBN</th></tr></thead><tbody>{books.map((b) => <tr key={b.id} className={detail?.id === b.id ? "active-row" : ""} onClick={() => selectOne(b.id)}><td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={t("Seleziona {0}", b.title)} checked={selected.has(b.id)} onChange={() => toggle(b.id)} /></td><td><button className="catalog-title-button" onClick={(event) => { event.stopPropagation(); void selectOne(b.id); }}>{b.title}</button>{duplicateIds.has(b.id) && <span className="duplicate-indicator" title={t("Seleziona due record e usa Unisci record per confrontarli")}>{t("Possibile duplicato")}</span>}</td><td>{b.author || t("N/D")}</td><td>{b.year ?? t("N/D")}</td><td>{b.genre || t("N/D")}</td><td>{b.location_names || t("N/D")}</td><td>{b.total_quantity}</td><td className="mono">{b.isbn || t("N/D")}</td></tr>)}</tbody></table></div>
        )}
      </div>
      <aside className={`detail-panel ${detail ? "visible" : ""}`}>
        {detail ? <BookDetailPanel detail={detail} onEdit={() => setBookModal({ open: true, edit: detail })} onDelete={() => { setSelected(new Set([detail.id])); setDeleteOpen(true); }} /> : <div className="detail-placeholder"><BookOpen size={30} /><h3>{t("Seleziona un libro")}</h3><p>{t("I dettagli appariranno qui.")}</p></div>}
      </aside>

      <BookModal open={bookModal.open} edit={bookModal.edit} locations={locations} genres={genres} onClose={() => setBookModal({ open: false })} onSaved={async () => { setBookModal({ open: false }); await reloadAll(); notify("success", bookModal.edit ? t("Libro aggiornato.") : t("Libro aggiunto.")); }} notify={notify} />
      <MoveModal open={moveOpen} locations={locations} count={selected.size} onClose={() => setMoveOpen(false)} onMove={async (loc) => { try { await api.moveBooks(Array.from(selected), loc); setMoveOpen(false); await reloadAll(); notify("success", t("Collocazione aggiornata.")); } catch (e) { notify("error", niceError(e)); } }} />
      <Modal open={deleteOpen} title={t("Conferma eliminazione")} onClose={() => setDeleteOpen(false)} width="480px"><p className="dialog-text">{t("Stai per spostare nel Cestino")} {selected.size} {selected.size === 1 ? t("libro") : t("libri")}{t(". Potrai ripristinarli dalla pagina Cestino.")}</p><div className="modal-actions"><button className="secondary" onClick={() => setDeleteOpen(false)}>{t("Annulla")}</button><button className="danger" data-management onClick={doDelete}><Trash2 size={17} /> {t("Elimina")}</button></div></Modal>
      <MergeBooksModal ids={mergeIds} onClose={() => setMergeIds(null)} onMerged={async (id) => { setMergeIds(null); setSelected(new Set([id])); await load(); await refreshCore(); await selectOne(id); notify("success", t("Record uniti. Collocazioni e quantità conservate.")); }} />
    </div>
  );
}

function BookDetailPanel({ detail, onEdit, onDelete }: { detail: BookDetail; onEdit: () => void; onDelete: () => void }) {
  return <><div className="detail-book-heading"><div className="detail-book-icon"><BookOpen size={23} /></div><div><h2>{detail.title}</h2><p className="detail-author">{detail.author || t("Autore non disponibile")}</p></div></div><div className="detail-fields"><Detail label={t("Editore")} value={detail.publisher || t("N/D")} /><Detail label={t("Anno di pubblicazione")} value={detail.year ?? t("N/D")} /><Detail label={t("Genere")} value={detail.genre || t("N/D")} /><Detail label="ISBN" value={detail.isbn || t("N/D")} /><div className="detail-block"><span>{t("Collocazioni ·")} {detail.total_quantity} {t("volumi")}</span>{detail.placements.map((p) => <div className="placement-chip" key={p.location_id}><MapPin size={14} /> {p.location_name}<b>{p.quantity}</b></div>)}</div><Detail label={t("Note")} value={detail.notes || "—"} /></div><div className="detail-actions"><button className="primary" data-management onClick={onEdit}><Pencil size={17} /> {t("Modifica")}</button><button className="danger-soft" data-management onClick={onDelete}><Trash2 size={17} /> {t("Elimina")}</button></div></>;
}
function Detail({ label, value }: { label: string; value: ReactNode }) { return <div className="detail-block"><span>{label}</span><strong>{value}</strong></div>; }

function BookModal({ open, edit, locations, genres, onClose, onSaved, notify }: { open: boolean; edit?: BookDetail; locations: LocationRow[]; genres: string[]; onClose: () => void; onSaved: () => void; notify: (t: "success" | "error", m: string) => void }) {
  const makeState = (): BookInput => ({ title: edit?.title || "", author: edit?.author || "", publisher: edit?.publisher || "", year: edit?.year || null, genre: edit?.genre || "", isbn: edit?.isbn || "", notes: edit?.notes || "", placements: edit?.placements.map((p) => ({ location_id: p.location_id, quantity: p.quantity })) || (locations[0] ? [{ location_id: locations[0].id, quantity: 1 }] : []) });
  const [form, setForm] = useState<BookInput>(makeState());
  useEffect(() => { if (open) setForm(makeState()); }, [open, edit]);
  const saveBook = async () => {
    if (!form.title.trim()) return notify("error", t("Inserisci il titolo."));
    if (form.placements.length === 0) return notify("error", t("Aggiungi almeno una collocazione."));
    try { edit ? await api.updateBook(edit.id, form) : await api.createBook(form); onSaved(); } catch (e) { notify("error", niceError(e)); }
  };
  const addPlacement = () => { const free = locations.find((l) => !form.placements.some((p) => p.location_id === l.id)); if (free) setForm({ ...form, placements: [...form.placements, { location_id: free.id, quantity: 1 }] }); };
  return <Modal open={open} title={edit ? t("Modifica libro") : t("Nuovo libro")} onClose={onClose} width="780px"><div className="form-grid"><Field label={t("Titolo *")}><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field><Field label={t("Autore")}><input value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} /></Field><Field label={t("Editore")}><input value={form.publisher} onChange={(e) => setForm({ ...form, publisher: e.target.value })} /></Field><Field label={t("Anno")}><input type="number" min="1000" max="2200" value={form.year ?? ""} onChange={(e) => setForm({ ...form, year: e.target.value ? Number(e.target.value) : null })} /></Field><datalist id="book-genres">{genres.map((genre) => <option key={genre} value={genre} />)}</datalist><Field label={t("Genere")}><input list="book-genres" value={form.genre} onChange={(e) => setForm({ ...form, genre: e.target.value })} /></Field><Field label="ISBN"><input value={form.isbn} onChange={(e) => setForm({ ...form, isbn: e.target.value })} /></Field><Field label={t("Note")}><textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field></div><div className="placements-editor"><div className="section-line"><div><strong>{t("Collocazioni e quantità *")}</strong><p>{t("Lo stesso titolo può essere presente in più punti.")}</p></div><button className="ghost" onClick={addPlacement} disabled={form.placements.length >= locations.length}><Plus size={16} /> {t("Aggiungi")}</button></div>{locations.length === 0 && <div className="inline-warning">{t("Prima crea almeno una collocazione.")}</div>}{form.placements.map((p, idx) => <div className="placement-row" key={`${p.location_id}-${idx}`}><select value={p.location_id} onChange={(e) => { const arr = [...form.placements]; arr[idx] = { ...p, location_id: Number(e.target.value) }; setForm({ ...form, placements: arr }); }}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select><input type="number" min="1" value={p.quantity} onChange={(e) => { const arr = [...form.placements]; arr[idx] = { ...p, quantity: Math.max(1, Number(e.target.value) || 1) }; setForm({ ...form, placements: arr }); }} /><button className="icon-button" onClick={() => setForm({ ...form, placements: form.placements.filter((_, i) => i !== idx) })}><X size={17} /></button></div>)}</div><div className="modal-actions"><button className="secondary" onClick={onClose}>{t("Annulla")}</button><button className="primary" data-management onClick={saveBook} disabled={locations.length === 0}><Check size={17} /> {t("Salva libro")}</button></div></Modal>;
}

function MoveModal({ open, locations, count, onClose, onMove }: { open: boolean; locations: LocationRow[]; count: number; onClose: () => void; onMove: (id: number) => void }) {
  const [loc, setLoc] = useState<number | null>(locations[0]?.id ?? null);
  useEffect(() => { setLoc(locations[0]?.id ?? null); }, [open, locations]);
  return <Modal open={open} title={t("Sposta {0} {1}", count, count === 1 ? t("libro") : t("libri"))} onClose={onClose} width="460px"><Field label={t("Nuova collocazione")}><select value={loc ?? ""} onChange={(e) => setLoc(Number(e.target.value))}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field><p className="hint">{t("Lo spostamento mantiene la quantità totale e sostituisce le collocazioni attuali.")}</p><div className="modal-actions"><button className="secondary" onClick={onClose}>{t("Annulla")}</button><button className="primary" disabled={!loc} data-management onClick={() => loc && onMove(loc)}><MapPin size={17} /> {t("Sposta")}</button></div></Modal>;
}

function LocationsPage({ locations, refresh, notify }: { locations: LocationRow[]; refresh: () => Promise<void>; notify: (t: "success" | "error", m: string) => void }) {
  const [openModal, setOpenModal] = useState(false);
  const [editing, setEditing] = useState<LocationRow | null>(null);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<LocationRow | null>(null);
  const [moveTo, setMoveTo] = useState<number | null>(null);
  const deleteVolumes = deleteTarget ? deleteTarget.volume_count + (deleteTarget.trash_volume_count || 0) : 0;
  const launch = (l?: LocationRow) => { setEditing(l || null); setName(l?.name || ""); setDesc(l?.description || ""); setOpenModal(true); };
  const saveLoc = async () => { if (!name.trim()) return notify("error", t("Inserisci un nome.")); try { editing ? await api.updateLocation(editing.id, name.trim(), desc.trim(), editing.sort_order) : await api.createLocation(name.trim(), desc.trim()); setOpenModal(false); await refresh(); notify("success", editing ? t("Collocazione aggiornata.") : t("Collocazione creata.")); } catch (e) { notify("error", niceError(e)); } };
  const del = async () => { if (!deleteTarget) return; try { await api.deleteLocation(deleteTarget.id, moveTo); setDeleteTarget(null); setMoveTo(null); await refresh(); notify("success", t("Collocazione eliminata.")); } catch (e) { notify("error", niceError(e)); } };
  return <><div className="page-head"><div><h1>{t("Collocazioni")}</h1><p>{t("Le posizioni sono libere: librerie, scaffali, armadi o qualsiasi nome preferiate.")}</p></div><button className="primary" data-management onClick={() => launch()}><Plus size={18} /> {t("Nuova collocazione")}</button></div>{locations.length === 0 ? <EmptyState title={t("Nessuna collocazione creata")} text={t("Inizia creando una posizione per i libri, ad esempio Libreria 1.")} actions={<button className="primary" data-management onClick={() => launch()}><Plus size={17} /> {t("Nuova collocazione")}</button>} /> : <div className="location-grid">{locations.map((l) => <div className="location-card static" key={l.id}><div className="location-icon"><Library size={22} /></div><div className="grow"><strong>{l.name}</strong><span>{l.volume_count} {t("volumi ·")} {l.book_count} {t("titoli")}</span><small>{l.description || t("Nessuna descrizione")}</small></div><div className="card-actions"><button className="icon-button" data-management onClick={() => launch(l)}><Pencil size={17} /></button><button className="icon-button danger-text" data-management onClick={() => { setDeleteTarget(l); setMoveTo(null); }}><Trash2 size={17} /></button></div></div>)}</div>}<Modal open={openModal} title={editing ? t("Modifica collocazione") : t("Nuova collocazione")} onClose={() => setOpenModal(false)} width="540px"><Field label={t("Nome *")}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Es. Libreria 1")} /></Field><Field label={t("Descrizione")}><textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={t("Descrizione opzionale")} /></Field><div className="modal-actions"><button className="secondary" onClick={() => setOpenModal(false)}>{t("Annulla")}</button><button className="primary" data-management onClick={saveLoc}><Check size={17} /> {t("Salva")}</button></div></Modal><Modal open={!!deleteTarget} title={t("Elimina collocazione")} onClose={() => setDeleteTarget(null)} width="520px"><p className="dialog-text">{deleteVolumes ? t("Questa collocazione contiene {0} volumi, compresi quelli nel Cestino. Scegli dove spostarli prima di eliminarla.", deleteVolumes) : t("Questa collocazione è vuota e può essere eliminata.")}</p>{deleteVolumes > 0 && <Field label={t("Sposta i libri in")}><select value={moveTo ?? ""} onChange={(e) => setMoveTo(Number(e.target.value))}><option value="">{t("Seleziona...")}</option>{locations.filter((l) => l.id !== deleteTarget?.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}<div className="modal-actions"><button className="secondary" onClick={() => setDeleteTarget(null)}>{t("Annulla")}</button><button className="danger" disabled={deleteVolumes > 0 && !moveTo} data-management onClick={del}><Trash2 size={17} /> {t("Elimina")}</button></div></Modal></>;
}

function ExportPage({ locations, settings, notify }: { locations: LocationRow[]; settings: AppInfo; notify: (t: "success" | "error", m: string) => void }) {
  const [scope, setScope] = useState("all"); const [loc, setLoc] = useState<number | null>(null); const [count, setCount] = useState(0);
  useEffect(() => { api.books({ locationId: scope === "location" ? loc : null }).then((b) => setCount(b.length)).catch(() => setCount(0)); }, [scope, loc]);
  const getBooks = () => api.books({ locationId: scope === "location" ? loc : null });
  const runCsv = async () => { try { const b = await getBooks(); if (!b.length) return notify("error", t("Nessun libro da esportare.")); const ok = await exportCsv(b, scope === "location" ? t("Catalogo_{0}", locations.find((l) => l.id === loc)?.name || t("Collocazione")) : t("Catalogo_completo")); if (ok) notify("success", t("CSV esportato.")); } catch (e) { notify("error", niceError(e)); } };
  const runPdf = async () => { try { const b = await getBooks(); if (!b.length) return notify("error", t("Nessun libro da esportare.")); const ok = await exportPdf(b, scope === "location" ? t("Catalogo_{0}", locations.find((l) => l.id === loc)?.name || t("Collocazione")) : t("Catalogo_completo"), settings); if (ok) notify("success", t("PDF esportato.")); } catch (e) { notify("error", niceError(e)); } };
  return <><div className="page-head"><div><h1>{t("Esporta")}</h1><p>{t("Crea copie CSV o PDF del catalogo.")}</p></div></div><div className="export-grid"><div className="panel"><h2>{t("Contenuto da esportare")}</h2><div className="choice-list"><label className={`choice ${scope === "all" ? "selected" : ""}`}><input type="radio" name="scope" checked={scope === "all"} onChange={() => setScope("all")} /><div><strong>{t("Catalogo completo")}</strong><span>{t("Tutti i titoli presenti nel database.")}</span></div></label><label className={`choice ${scope === "location" ? "selected" : ""}`}><input type="radio" name="scope" checked={scope === "location"} onChange={() => setScope("location")} /><div><strong>{t("Una collocazione")}</strong><span>{t("Esporta solo i libri di una posizione.")}</span></div></label></div>{scope === "location" && <Field label={t("Collocazione")}><select value={loc ?? ""} onChange={(e) => setLoc(e.target.value ? Number(e.target.value) : null)}><option value="">{t("Seleziona...")}</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}<div className="export-count">{count} {t("titoli pronti per l'esportazione")}</div></div><div className="panel"><h2>{t("Formato")}</h2><div className="format-cards"><button onClick={runCsv}><div className="format-icon csv">CSV</div><div><strong>{t("CSV strutturato")}</strong><span>{t("Per importazioni, elaborazioni e backup leggibile.")}</span></div><ChevronRight size={19} /></button><button onClick={runPdf}><div className="format-icon pdf">PDF</div><div><strong>{t("PDF catalogo")}</strong><span>{t("Documento ordinato per consultazione o stampa.")}</span></div><ChevronRight size={19} /></button></div></div></div></>;
}

function BackupPage({ refresh, notify }: { refresh: () => Promise<void>; notify: (t: "success" | "error", m: string) => void }) {
  const [restorePath, setRestorePath] = useState("");
  const [backupStatus, setBackupStatus] = useState<{directory: string; error: string | null} | null>(null);
  useEffect(() => { api.backupStatus().then(setBackupStatus).catch((e) => notify("error", niceError(e))); }, []);
  const backup = async () => { const path = await save({ title: t("Salva backup"), defaultPath: `shelfdesk-${new Date().toISOString().slice(0, 10)}.db`, filters: [{ name: t("Database SQLite"), extensions: ["db", "sqlite"] }] }); if (!path) return; try { await api.backup(path); notify("success", t("Backup creato correttamente.")); } catch (e) { notify("error", niceError(e)); } };
  const chooseRestore = async () => { const path = await open({ title: t("Ripristina backup"), multiple: false, filters: [{ name: t("Database SQLite"), extensions: ["db", "sqlite"] }] }); if (!path || Array.isArray(path)) return; setRestorePath(path); };
  const confirmRestore = async () => { if (!restorePath) return; try { await api.restore(restorePath); setRestorePath(""); await refresh(); notify("success", t("Backup ripristinato.")); } catch (e) { notify("error", niceError(e)); } };
  return <><div className="page-head"><div><h1>Backup</h1><p>{t("Proteggi il catalogo con copie complete del database locale.")}</p></div></div><div className="backup-grid"><div className="panel action-card"><DatabaseBackup size={38} /><h2>{t("Crea backup")}</h2><p>{t("Salva una copia completa del database in una cartella o su una chiavetta USB.")}</p><button className="primary" onClick={backup}><Download size={18} /> {t("Crea backup")}</button></div><div className="panel action-card"><ArchiveRestore size={38} /><h2>{t("Ripristina backup")}</h2><p>{t("Verifica l'integrità del file prima di sostituire il database corrente.")}</p><button className="secondary" data-management onClick={chooseRestore}><Upload size={18} /> {t("Ripristina")}</button></div></div><section className="panel backup-status"><h2>{t("Backup automatici")}</h2><p>{t("Al primo avvio del giorno viene salvata una copia locale. Sono conservati gli ultimi 30 backup automatici.")}</p>{backupStatus && <p className="hint">{backupStatus.directory}</p>}{backupStatus?.error && <p className="inline-warning" role="alert">{t("Backup automatico non riuscito:")} {backupStatus.error}</p>}<p className="hint">{t("Prima del ripristino e dello svuotamento del Cestino viene creata una copia di sicurezza.")}</p></section><Modal open={!!restorePath} title={t("Conferma ripristino")} onClose={() => setRestorePath("")} width="520px"><p className="dialog-text">{t("Il database attuale verrà sostituito dal backup selezionato. Prima del ripristino il file verrà controllato per verificarne l'integrità.")}</p><div className="modal-actions"><button className="secondary" onClick={() => setRestorePath("")}>{t("Annulla")}</button><button className="primary" data-management onClick={confirmRestore}><ArchiveRestore size={17} /> {t("Ripristina database")}</button></div></Modal></>;
}

function AboutPage({ notify }: { notify: (t: "success" | "error", m: string) => void }) {
  const openLink = async (url: string) => {
    try { await openExternal(url); } catch (error) { notify("error", niceError(error)); }
  };
  return <div className="about-wrap"><div className="about-layout">
    <section className="about-card" aria-labelledby="about-app-title">
      <div className="about-logo"><BookOpen size={46} /></div>
      <span className="eyebrow">{t("INFORMAZIONI")}</span>
      <h1 id="about-app-title">{appInfo.app_name}</h1><p className="about-version">{t("Versione 1.0.0")}</p>
      <div className="about-copy">
        <p>{t("Un catalogo per biblioteche e collezioni personali.")}</p>
        <p className="about-description">{t("I libri e le collocazioni sono salvati su questo computer.")}</p>
      </div>
    </section>
    <section className="developer-card" aria-labelledby="about-developer-title">
      <div className="developer-heading">
        <img className="developer-logo" src="/assets/diaboliko-logo.png" alt={t("Logo personale Diaboliko")} width={64} height={64} />
        <div>
          <span className="developer-label">{t("Sviluppata da")}</span>
          <h2 id="about-developer-title">Diaboliko</h2>
        </div>
      </div>
      <div className="about-links">
        <a href={appInfo.developer_site} onClick={(event) => { event.preventDefault(); void openLink(appInfo.developer_site); }}><span className="about-link-icon"><Globe size={20} aria-hidden="true" /></span><div><small>{t("Sito web")}</small><strong>https://diaboliko.dev</strong></div><ChevronRight size={18} aria-hidden="true" /></a>
      </div>
      <div className="support-note"><CircleHelp size={20} aria-hidden="true" /><p>{t("Quando segnali un problema, indica la versione di ShelfDesk e usa dati di esempio.")}</p></div>
      <footer>&copy; 2026 Diaboliko</footer>
    </section>
    <section className="panel language-panel">
      <label htmlFor="language">{t("Lingua")} / {language === "en" ? "Italiano" : "English"}</label>
      <select id="language" value={language} onChange={(event) => setLanguage(event.target.value)}>
        <option value="it" lang="it">Italiano</option>
        <option value="en" lang="en">English</option>
      </select>
    </section>
    <SecuritySection />
  </div></div>;
}
