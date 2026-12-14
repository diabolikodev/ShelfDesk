import { t } from "../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { catalogChips, catalogFacets, emptyCatalogFilters } from "../lib/catalog";
import { genreOptions, normalizeGenre } from "../lib/genres";
import type { BookRow, CatalogFilters as Filters, CatalogSort, LocationRow, MissingField } from "../types";

export function CatalogFilters({ filters, onChange, sort, onSort, locations, genres, books }: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  sort: CatalogSort;
  onSort: (sort: CatalogSort) => void;
  locations: LocationRow[];
  genres: string[];
  books: BookRow[];
}) {
  const [expanded, setExpanded] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => { if (!toolbarRef.current?.contains(event.target as Node)) setExpanded(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setExpanded(false); triggerRef.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [expanded]);
  const facets = useMemo(() => catalogFacets(books), [books]);
  const genreTree = useMemo(() => genreOptions(genres), [genres]);
  const chips = catalogChips(filters, locations);
  const patch = (value: Partial<Filters>) => onChange({ ...filters, ...value });
  const missingFields: Array<{ key: MissingField; label: string }> = [
    { key: "author", label: t("Autore mancante") }, { key: "year", label: t("Anno mancante") },
    { key: "publisher", label: t("Editore mancante") }, { key: "genre", label: t("Genere mancante") },
  ];
  const advancedCount = chips.filter((chip) => !["location", "genre", "isbn"].includes(chip.key)).length;
  return <>
    <div className="catalog-toolbar" ref={toolbarRef}>
      <div className="filters catalog-primary-filters">
        <select aria-label={t("Filtra per collocazione")} value={filters.locationId ?? ""} onChange={(event) => patch({ locationId: event.target.value ? Number(event.target.value) : null })}>
          <option value="">{t("Tutte le collocazioni")}</option>{locations.map((location) => <option value={location.id} key={location.id}>{location.name} · {location.volume_count} {t("volumi")}</option>)}
        </select>
        <select aria-label={t("Filtra per genere")} value={filters.genre} onChange={(event) => patch({ genre: event.target.value })}>
          <option value="">{t("Tutti i generi")}</option>{genreTree.map((genre) => <option value={genre.value} key={genre.value}>{"\u00a0\u00a0".repeat(genre.depth)}{genre.depth > 0 ? "↳ " : ""}{genre.label} ({facets.genreCounts.get(normalizeGenre(genre.value)) || 0})</option>)}
        </select>
        <select aria-label={t("Filtra per ISBN")} value={filters.isbnState} onChange={(event) => patch({ isbnState: event.target.value as Filters["isbnState"] })}>
          <option value="">{t("ISBN: tutti")}</option><option value="present">{t("ISBN presente")}</option><option value="missing">{t("ISBN mancante")}</option>
        </select>
        <button ref={triggerRef} className={`secondary ${expanded ? "filter-open" : ""}`} onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="catalog-advanced-filters"><SlidersHorizontal size={16} /> {t("Altri filtri")}{advancedCount > 0 && <span className="filter-count">{advancedCount}</span>}</button>
        <select aria-label={t("Ordina")} value={sort} onChange={(event) => onSort(event.target.value as CatalogSort)}>
          <option value="title_asc">{t("Titolo A–Z")}</option><option value="title_desc">{t("Titolo Z–A")}</option>
          <option value="author_asc">{t("Autore A–Z")}</option><option value="author_desc">{t("Autore Z–A")}</option>
          <option value="year_desc">{t("Anno più recente")}</option><option value="year_asc">{t("Anno più vecchio")}</option>
          <option value="quantity_desc">{t("Quantità maggiore")}</option><option value="quantity_asc">{t("Quantità minore")}</option>
          <option value="recent">{t("Ultimi inseriti")}</option>
        </select>
      </div>
      {expanded && <div id="catalog-advanced-filters" className="advanced-filters" role="region" aria-label={t("Altri filtri")}>
        <div className="advanced-filters-head"><strong>{t("Altri filtri")}</strong><button className="icon-button" aria-label={t("Chiudi altri filtri")} onClick={() => setExpanded(false)}><X size={18} /></button></div>
        <datalist id="catalog-authors">{facets.authors.map((author) => <option key={author} value={author} />)}</datalist>
        <datalist id="catalog-publishers">{facets.publishers.map((publisher) => <option key={publisher} value={publisher} />)}</datalist>
        <div className="advanced-filters-grid">
          <label className="field"><span>{t("Autore")}</span><input list="catalog-authors" value={filters.author} placeholder={t("Tutti gli autori")} onChange={(event) => patch({ author: event.target.value })} /></label>
          <label className="field"><span>{t("Editore")}</span><input list="catalog-publishers" value={filters.publisher} placeholder={t("Tutti gli editori")} onChange={(event) => patch({ publisher: event.target.value })} /></label>
          <fieldset className="filter-group"><legend>{t("Anno")}</legend><div className="year-range">
            <label className="field"><span>{t("Da")}</span><input type="number" step="1" value={filters.yearFrom ?? ""} onChange={(event) => patch({ yearFrom: event.target.value ? Number(event.target.value) : null })} /></label>
            <label className="field"><span>{t("A")}</span><input type="number" step="1" value={filters.yearTo ?? ""} onChange={(event) => patch({ yearTo: event.target.value ? Number(event.target.value) : null })} /></label>
          </div><label className="filter-checkbox"><input type="checkbox" checked={filters.includeUnknownYear} onChange={(event) => patch({ includeUnknownYear: event.target.checked })} /> {t("Includi anno N/D")}</label>
            {filters.yearFrom != null && filters.yearTo != null && filters.yearFrom > filters.yearTo && <p className="danger-text">{t("L’anno iniziale supera quello finale.")}</p>}
          </fieldset>
          <div><label className="field"><span>{t("Quantità")}</span><select value={filters.quantity} onChange={(event) => patch({ quantity: event.target.value as Filters["quantity"] })}>
            <option value="">{t("Qualsiasi quantità")}</option><option value="one">{t("1 copia")}</option><option value="multiple">{t("Più copie")}</option>
          </select></label><label className="field"><span>{t("Note")}</span><select value={filters.notes} onChange={(event) => patch({ notes: event.target.value as Filters["notes"] })}>
            <option value="">{t("Tutti")}</option><option value="with">{t("Con note")}</option><option value="without">{t("Senza note")}</option>
          </select></label></div>
          <fieldset className="filter-group filter-group-wide"><legend>{t("Dati mancanti")}</legend><div className="missing-fields">
            <label className="filter-checkbox"><input type="checkbox" checked={filters.isbnState === "missing"} onChange={(event) => patch({ isbnState: event.target.checked ? "missing" : "" })} /> {t("ISBN mancante")}</label>
            {missingFields.map((field) => <label className="filter-checkbox" key={field.key}><input type="checkbox" checked={filters.missing.includes(field.key)} onChange={(event) => patch({ missing: event.target.checked ? [...filters.missing, field.key] : filters.missing.filter((value) => value !== field.key) })} /> {field.label}</label>)}
          </div></fieldset>
        </div>
      </div>}
    </div>
    {chips.length > 0 && <div className="active-filters" aria-label={t("Filtri attivi")}>
      {chips.map((chip) => <button className="filter-chip" key={chip.key} onClick={() => patch(chip.clear)} aria-label={t("Rimuovi filtro {0}", chip.label)}>{chip.label}<X size={13} /></button>)}
      <button className="clear-filters" onClick={() => onChange(emptyCatalogFilters())}>{t("Azzera filtri")}</button>
    </div>}
  </>;
}
