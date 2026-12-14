const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const { test } = require("node:test");

// Execute the project's TypeScript directly, without another test dependency.
for (const extension of [".ts", ".tsx"]) {
  require.extensions[extension] = (module, filename) => {
    const source = fs.readFileSync(filename, "utf8");
    const result = ts.transpileModule(source, { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } });
    module._compile(result.outputText, filename);
  };
}

const { rowsToImport, booksToCsv } = require("../src/lib/csv.ts");
const { planImport, updateImportEntries } = require("../src/lib/import.ts");
const { emptyCatalogFilters, filterCatalog, catalogChips, catalogFacets, possibleDuplicateIds, mergePlacementPreview } = require("../src/lib/catalog.ts");
const { genreOptions, normalizeGenre } = require("../src/lib/genres.ts");

const csv = '\uFEFFN.;Titolo;Autore;Editore;Anno;Genere;ISBN;Libreria;Scaffale;Quantità;Note\r\n1;"Titolo; uno";Autore;Editore;2020;Religione/Spiritualità;978-1-2345-6789-7;Sala A;Ignorato;2;"Nota\nmultilinea"\r\n2;Secondo;Autore;;N/D;Patristica / Teologia;;;Sala B;3;\r\n3;;Autore;;;;;;;abc;Da correggere';
const entry = (key, patch = {}) => ({ key, included: true, title: `Titolo ${key}`, author: "Autore", location_name: "CSV", quantity: 1, ...patch });
const existing = { id: 7, title: "Libro esistente", author: "Autore", publisher: "Editore", year: 2020, genre: "Religione / Spiritualità", isbn: "9781234567897", location_names: "Sala A · Sala B", total_quantity: 4, notes: "Note", created_at: "2026-10-10" };
const csvDestination = { mode: "csv", location_name: "" };

test("CSV compatibility, library priority, shelf fallback and incomplete rows remain editable", () => {
  const parsed = rowsToImport(csv);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].title, "Titolo; uno");
  assert.equal(parsed.rows[0].location_name, "Sala A");
  assert.equal(parsed.rows[1].location_name, "Sala B");
  assert.equal(parsed.rows[0].publisher, "Editore");
  assert.equal(parsed.rows[0].notes, "Nota\nmultilinea");
  assert.equal(parsed.rows[2].title, "");
  assert.equal(parsed.rows[2].location_name, "");
  assert.equal(parsed.rows[2].quantity, 0);
  const priority = rowsToImport("Titolo,Scaffale,Libreria,Collocazione\nA,Fallback,Principale,Altra");
  assert.equal(priority.rows[0].location_name, "Principale");
  const fallback = rowsToImport("Titolo,Scaffale,Libreria,Collocazione\nA,Fallback,,Altra");
  assert.equal(fallback.rows[0].location_name, "Fallback");
});

test("all CSV rows are available, manual destination replaces every location and never defaults", () => {
  const data = "Titolo,Libreria\n" + Array.from({ length: 57 }, (_, index) => `Libro ${index},Libreria 1`).join("\n");
  const rows = rowsToImport(data).rows.map((row, key) => ({ ...row, key, included: true }));
  assert.equal(rows.length, 57);
  const noDestination = planImport(rows, [], { mode: "manual", location_name: "" });
  assert.ok(noDestination.every((row) => row.errors.includes("Scegli una collocazione")));
  const manual = planImport(rows, [], { mode: "manual", location_name: "Sala scelta" });
  assert.ok(manual.every((row) => row.submission.location_name === "Sala scelta"));
  assert.ok(rows.every((row) => row.location_name === "Libreria 1"));
});

test("preview edits, exclusion/reinclusion, removal and volume counts affect only the session", () => {
  const original = rowsToImport(csv).rows;
  let session = original.map((row, key) => ({ ...row, key, included: true }));
  session[0] = { ...session[0], title: "Corretto", author: "Nuovo autore", publisher: "Nuovo editore", year: 2021, genre: "Nuovo genere", isbn: "", location_name: "Modificata", quantity: 8 };
  session[1] = { ...session[1], included: false };
  session = session.filter((row) => row.key !== 2);
  let plan = planImport(session, [], csvDestination);
  assert.equal(plan.filter((row) => row.importing).length, 1);
  assert.equal(plan.filter((row) => row.importing).reduce((total, row) => total + row.entry.quantity, 0), 8);
  assert.equal(plan[0].submission.publisher, "Nuovo editore");
  assert.equal(plan[0].submission.location_name, "Modificata");
  session[1] = { ...session[1], included: true };
  plan = planImport(session, [], csvDestination);
  assert.equal(plan.filter((row) => row.importing).length, 2);
  assert.equal(original[0].title, "Titolo; uno");
  assert.equal(original[0].quantity, 2);
  assert.equal(rowsToImport(csv).rows[0].quantity, 2);
});

test("ISBN duplicates default to skip, explicit copies and new records preserve visible IDs", () => {
  const duplicate = entry(0, { isbn: "978-1-2345-6789-7" });
  let plan = planImport([duplicate], [existing], csvDestination);
  assert.equal(plan[0].duplicate, true); assert.equal(plan[0].importing, false); assert.equal(plan[0].action, "skip");
  plan = planImport([{ ...duplicate, action: "copy", quantity: 3 }], [existing], csvDestination);
  assert.equal(plan[0].submission.copy_book_id, 7);
  assert.deepEqual(plan[0].submission.duplicate_ids, [7]);
  assert.equal(plan[0].submission.quantity, 3);
  assert.equal(planImport([{ ...duplicate, action: "new" }], [existing], csvDestination)[0].importing, true);
  const multiple = planImport([{ ...duplicate, action: "copy" }], [existing, { ...existing, id: 8 }], csvDestination);
  assert.ok(multiple[0].errors.length);
  assert.equal(planImport([{ ...duplicate, action: "copy", copy_book_id: 8 }], [existing, { ...existing, id: 8 }], csvDestination)[0].errors.length, 0);
});

test("duplicates in the same CSV are explicit and recomputed after excluding their source", () => {
  const first = entry(0, { isbn: existing.isbn });
  const second = entry(1, { isbn: existing.isbn });
  let plan = planImport([first, second], [], csvDestination);
  assert.equal(plan[1].action, "skip");
  plan = planImport([first, { ...second, action: "copy" }], [], csvDestination);
  assert.equal(plan[1].submission.copy_row_key, 0);
  assert.deepEqual(plan[1].submission.duplicate_row_keys, [0]);
  plan = planImport([{ ...first, included: false }, second], [], csvDestination);
  assert.equal(plan[1].duplicate, false); assert.equal(plan[1].importing, true);
});

test("matching title and author without ISBN warns without blocking; missing author is not a match", () => {
  const possible = entry(0, { title: "  LIBRO   esistente ", author: "autore" });
  const plan = planImport([possible, { ...possible, key: 1 }], [existing], csvDestination);
  assert.equal(plan[0].possible.length, 1); assert.equal(plan[0].importing, true);
  assert.equal(plan[1].possibleSession.length, 1);
  assert.equal(planImport([entry(0, { title: existing.title, author: "" })], [existing], csvDestination)[0].possible.length, 0);
});

test("genre hierarchy includes implicit parents, deduplicates spelling variants and allows new values", () => {
  const tree = genreOptions([" Religione/Spiritualità ", "religione / spiritualità", "Religione / Liturgia", "Esegesi / Nuovo Testamento"]);
  assert.equal(tree.length, 5);
  assert.equal(tree.filter((node) => normalizeGenre(node.value) === "religione").length, 1);
  assert.equal(tree.find((node) => node.value.endsWith("Spiritualità")).depth, 1);
  assert.equal(normalizeGenre(" RELIGIONE /spiritualità "), "religione / spiritualità");
  assert.equal(planImport([entry(0, { genre: "Genere appena inserito" })], [], csvDestination)[0].submission.genre, "Genere appena inserito");
});

test("CSV and PDF exports still use native save and write commands", async () => {
  const writes = [];
  global.window = { atob, btoa, __TAURI_INTERNALS__: { invoke: async (command, args) => {
    if (command === "plugin:dialog|save") return args.options.defaultPath;
    if (command === "write_text_file" || command === "write_binary_file") { writes.push({ command, ...args }); return; }
    throw new Error(`Unexpected command ${command}`);
  } } };
  const { exportCsv, exportPdf } = require("../src/lib/export.ts");
  const info = { app_name: "ShelfDesk", export_title: "ShelfDesk" };
  assert.equal(await exportCsv([existing], "Catalogo"), true);
  assert.equal(writes[0].path, "Catalogo.csv");
  const reimport = rowsToImport(writes[0].contents).rows[0];
  assert.equal(reimport.title, existing.title); assert.equal(reimport.quantity, 4);
  assert.equal(reimport.publisher, "Editore");
  assert.ok(booksToCsv([existing]).startsWith("\uFEFF"));
  assert.equal(await exportPdf([existing], "Catalogo", info), true);
  assert.equal(writes[1].path, "Catalogo.pdf");
  const pdf = Buffer.from(writes[1].bytes).toString("latin1");
  assert.ok(pdf.startsWith("%PDF-")); assert.ok(pdf.includes("ShelfDesk"));
  assert.ok(pdf.includes("Libro esistente")); assert.ok(pdf.includes("%%EOF"));
  delete global.window;
});

test("empty app renders fixed branding, footer button and no settings navigation", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const App = require("../src/App.tsx").default;
  const markup = renderToStaticMarkup(React.createElement(App));
  assert.ok(markup.includes("ShelfDesk"));
  assert.ok(markup.includes("Nessuna collocazione creata"));
  assert.ok(markup.includes("Catalogo ancora vuoto"));
  assert.ok(markup.includes("Informazioni — Sviluppato da Diaboliko v1.0.0"));
  assert.ok(!markup.includes("Impostazioni"));
});

const catalog = [
  { ...existing, id: 1, title: "Bibbia", author: "Ravasi", publisher: "San Paolo", year: 2001, location_ids: [1, 2], total_quantity: 2, notes: "Annotazioni" },
  { ...existing, id: 2, title: "Atlante", author: "Ravasi", publisher: "San Paolo", year: null, genre: "religione/ Liturgia", isbn: null, location_ids: [1], total_quantity: 1, notes: null },
  { ...existing, id: 3, title: "Commento", author: "Perego", publisher: "Editrice", year: 1990, isbn: "9788821538278", location_ids: [2], total_quantity: 4, notes: null },
  { ...existing, id: 4, title: "Zeta", author: " N/D ", publisher: null, year: null, genre: "n/d", isbn: "ND", location_ids: [3], total_quantity: 1, notes: "N/D" },
];
const ids = (rows) => rows.map((row) => row.id);

test("single query searches title, author, ISBN and publisher; clearing restores titles and volumes", () => {
  const filters = emptyCatalogFilters();
  assert.deepEqual(ids(filterCatalog(catalog, " BIBBIA ", filters, "title_asc")), [1]);
  assert.deepEqual(ids(filterCatalog(catalog, "ravasi", filters, "title_asc")), [2, 1]);
  assert.deepEqual(ids(filterCatalog(catalog, "978-1-2345-6789-7", filters, "title_asc")), [1]);
  assert.deepEqual(ids(filterCatalog(catalog, "EDITRICE", filters, "title_asc")), [3]);
  const cleared = filterCatalog(catalog, "", filters, "title_asc");
  assert.equal(cleared.length, 4); assert.equal(cleared.reduce((sum, book) => sum + book.total_quantity, 0), 8);
});

test("all filters combine, year N/D is optional, hierarchy uses normalized paths", () => {
  const filters = { ...emptyCatalogFilters(), locationId: 1, genre: "RELIGIONE", author: "Ravasi", publisher: "San Paolo", yearFrom: 2000, yearTo: 2010, includeUnknownYear: false, quantity: "multiple", notes: "with", isbnState: "present" };
  const result = filterCatalog(catalog, "", filters, "title_asc");
  assert.deepEqual(ids(result), [1]); assert.equal(result[0].total_quantity, 2);
  assert.deepEqual(ids(filterCatalog(catalog, "", { ...filters, includeUnknownYear: true, quantity: "", notes: "", isbnState: "" }, "title_asc")), [2, 1]);
  assert.deepEqual(ids(filterCatalog(catalog, "", { ...emptyCatalogFilters(), genre: " religione/Spiritualità " }, "title_asc")), [1, 3]);
  assert.deepEqual(ids(filterCatalog(catalog, "", { ...emptyCatalogFilters(), genre: "Religione" }, "title_asc")), [2, 1, 3]);
});

test("missing fields, quantity and notes use null/blank/N-D consistently", () => {
  assert.deepEqual(ids(filterCatalog(catalog, "", { ...emptyCatalogFilters(), missing: ["author", "publisher", "year", "genre"] }, "title_asc")), [4]);
  assert.deepEqual(ids(filterCatalog(catalog, "", { ...emptyCatalogFilters(), isbnState: "missing", quantity: "one", notes: "without" }, "title_asc")), [2, 4]);
  assert.deepEqual(ids(filterCatalog(catalog, "", { ...emptyCatalogFilters(), missing: ["year"], includeUnknownYear: false }, "title_asc")), []);
});

test("active filter chips remove individual conditions and reset restores all records", () => {
  const filters = { ...emptyCatalogFilters(), locationId: 1, genre: "Religione", author: "Ravasi", yearFrom: 1990, yearTo: 2010, isbnState: "missing" };
  const chips = catalogChips(filters, [{ id: 1, name: "Sala A" }]);
  assert.equal(chips.length, 5);
  const withoutAuthor = { ...filters, ...chips.find((chip) => chip.key === "author").clear };
  assert.equal(withoutAuthor.author, ""); assert.equal(withoutAuthor.genre, "Religione"); assert.equal(withoutAuthor.locationId, 1);
  assert.equal(catalogChips(emptyCatalogFilters(), []).length, 0);
  assert.equal(filterCatalog(catalog, "", emptyCatalogFilters(), "title_asc").length, 4);
});

test("all nine sorts are stable, put missing author/year last and do not mutate rows", () => {
  const expected = { title_asc: [2, 1, 3, 4], title_desc: [4, 3, 1, 2], author_asc: [3, 1, 2, 4], author_desc: [1, 2, 3, 4],
    year_desc: [1, 3, 2, 4], year_asc: [3, 1, 2, 4], quantity_desc: [3, 1, 2, 4], quantity_asc: [2, 4, 1, 3], recent: [4, 3, 2, 1] };
  const original = JSON.stringify(catalog);
  for (const [sort, order] of Object.entries(expected)) {
    assert.deepEqual(ids(filterCatalog(catalog, "", emptyCatalogFilters(), sort)), order);
    assert.deepEqual(ids(filterCatalog([...catalog].reverse(), "", emptyCatalogFilters(), sort)), order);
  }
  assert.equal(JSON.stringify(catalog), original);
});

test("author/publisher autocomplete and genre counts come from the full catalog", () => {
  const facets = catalogFacets(catalog);
  assert.deepEqual(facets.authors, ["Perego", "Ravasi"]);
  assert.deepEqual(facets.publishers, ["Editrice", "San Paolo"]);
  assert.equal(facets.genreCounts.get("religione"), 3);
  assert.equal(facets.genreCounts.get("religione / spiritualità"), 2);
  filterCatalog(catalog, "Bibbia", emptyCatalogFilters(), "title_asc");
  assert.equal(catalogFacets(catalog).genreCounts.get("religione"), 3);
});

test("duplicate indicators are advisory and merge preview sums shared and distinct locations", () => {
  const duplicates = possibleDuplicateIds([catalog[0], { ...catalog[0], id: 5, isbn: "978-1-2345-6789-7" }, { ...catalog[0], id: 6, isbn: null, title: " BIBBIA " }]);
  assert.deepEqual([...duplicates].sort(), [1, 5, 6]);
  const placements = mergePlacementPreview([
    { placements: [{ location_id: 1, location_name: "Sala A", quantity: 1 }, { location_id: 2, location_name: "Sala B", quantity: 2 }] },
    { placements: [{ location_id: 1, location_name: "Sala A", quantity: 3 }, { location_id: 3, location_name: "Sala C", quantity: 4 }] },
  ]);
  assert.deepEqual(placements.map((placement) => [placement.location_id, placement.quantity]), [[1, 4], [2, 2], [3, 4]]);
});

test("import genre remains attached to its key after edits, bulk updates, reorder, exclude and remove", () => {
  const original = [entry(10, { title: "A", genre: "Bibbia / Studi" }), entry(20, { title: "B", genre: "Esegesi / Antico Testamento" }), entry(30, { title: "C", genre: "Patristica / Teologia" }), entry(40, { title: "D", genre: "Religione / Liturgia" })];
  let session = [original[2], original[0], original[3], original[1]];
  session = updateImportEntries(session, new Set([10, 40]), { genre: "Religione / Spiritualità" });
  session = updateImportEntries(session, new Set([20]), { included: false });
  session = updateImportEntries(session, new Set([30]), { genre: " Patristica/Teologia " });
  session = session.filter((entry) => entry.key !== 40).sort((a, b) => b.title.localeCompare(a.title));
  const submitted = planImport(session, [], csvDestination).filter((row) => row.importing).map((row) => [row.submission.key, row.submission.title, row.submission.genre]);
  assert.deepEqual(submitted, [[30, "C", " Patristica/Teologia "], [10, "A", "Religione / Spiritualità"]]);
  session = updateImportEntries(session, new Set([20]), { included: true });
  assert.equal(planImport(session, [], csvDestination).find((row) => row.entry.key === 20).submission.genre, "Esegesi / Antico Testamento");
  assert.equal(original[0].genre, "Bibbia / Studi");
});

test("Windows startup is maximized with normal decorated, resizable window controls", () => {
  const config = JSON.parse(fs.readFileSync(require("node:path").join(__dirname, "../src-tauri/tauri.conf.json"), "utf8"));
  const window = config.app.windows[0];
  assert.equal(window.maximized, true); assert.equal(window.resizable, true); assert.equal(window.fullscreen, false);
  assert.notEqual(window.decorations, false); assert.notEqual(window.alwaysOnTop, true);
  assert.notEqual(window.minimizable, false); assert.notEqual(window.maximizable, false); assert.notEqual(window.closable, false);
});

test("language choice overrides the system and supports Italian regions", () => {
  const { detectLanguage } = require("../src/lib/i18n.ts");
  assert.equal(detectLanguage(null, "it-CH"), "it");
  assert.equal(detectLanguage("en", "it-IT"), "en");
  assert.equal(detectLanguage("it", "en-US"), "it");
  assert.equal(detectLanguage(null, "de-DE"), "en");
});

test("English CSV headers work in Italian and preserve user text", () => {
  const data = rowsToImport("No.,Title,Author,Publisher,Year,Genre,Bookcase,Shelf,Quantity,Notes\n7,Libro,Writer,House,2021,Design,,Room A,2,Titolo");
  assert.deepEqual(data.rows[0], { number: "7", title: "Libro", author: "Writer", publisher: "House", year: 2021, genre: "Design", isbn: "", location_name: "Room A", quantity: 2, notes: "Titolo" });
});
