// Focused UI checks against the built frontend. Native commands use in-memory
// fixtures; real SQLite operations are covered by the Rust tests.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { spawn } = require("node:child_process");

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const dist = path.resolve(__dirname, "../dist");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "catalogo-ui-test-"));
const screenshot = path.join(os.tmpdir(), `catalogo-ui-preview-${Date.now()}.png`);
const browserPath = process.env.CATALOGO_TEST_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
let browser, socket;
let messageId = 0;
const pending = new Map();
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;
  const file = path.resolve(dist, "." + (pathname === "/" ? "/index.html" : pathname));
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
  response.setHeader("Content-Type", ({ ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".png": "image/png" })[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(response);
});

function cdp(method, params = {}) {
  const id = ++messageId;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timeout });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ": " + result.exceptionDetails.exception?.description);
  return result.result.value;
}
async function waitFor(expression) {
  const deadline = Date.now() + 10000;
  do { if (await evaluate(expression)) return; await pause(40); } while (Date.now() < deadline);
  throw new Error(`UI timeout: ${expression}`);
}
async function input(selector, value) {
  await evaluate(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) throw new Error('Missing input');
    Object.getOwnPropertyDescriptor(element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set.call(element, ${JSON.stringify(String(value))});
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); })()`);
}
async function click(selector) { await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); }
async function button(text) {
  await evaluate(`(() => { const root = [...document.querySelectorAll('.modal')].at(-1) || document; const element = [...root.querySelectorAll('button')].find(element => element.textContent.trim() === ${JSON.stringify(text)}); if (!element) throw new Error('Missing button: ' + ${JSON.stringify(text)}); element.click(); })()`);
}
async function checkbox(label) {
  await evaluate(`(() => { const element = [...document.querySelectorAll('label')].find(element => element.textContent.trim() === ${JSON.stringify(label)}); if (!element) throw new Error('Missing checkbox'); element.querySelector('input').click(); })()`);
}
async function key(key, code, virtual, modifiers = 0) {
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: virtual, modifiers });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: virtual, modifiers });
}

const mockNative = `(() => {
  if (!localStorage.getItem("shelfdesk.language")) localStorage.setItem("shelfdesk.language", "it");
  const base = { author: 'Ravasi', publisher: 'San Paolo', year: 2001, genre: 'Religione / Spiritualità', isbn: '9781234567897', notes: 'Annotazioni', created_at: '2026-10-10 10:00:00' };
  const placement = (location_id, quantity) => ({ location_id, location_name: 'Sala ' + String.fromCharCode(64 + location_id), quantity });
  const data = [
    { ...base, id: 1, title: 'Bibbia', placements: [placement(1, 1), placement(2, 1)] },
    { ...base, id: 2, title: 'Atlante', year: null, genre: 'Religione / Liturgia', isbn: null, notes: null, placements: [placement(1, 1)] },
    { ...base, id: 3, title: 'Commento', author: 'Perego', publisher: 'Editrice', year: 1990, isbn: '9788821538278', notes: null, placements: [placement(2, 4)] },
    { ...base, id: 4, title: 'Zeta', author: null, publisher: null, year: null, genre: null, isbn: null, notes: null, placements: [placement(3, 1)] },
  ];
  const books = (trash = false) => data.filter(book => !!book.deleted_at === trash).map(book => ({ ...book, location_names: book.placements.map(p => p.location_name).join(' · '), location_ids: book.placements.map(p => p.location_id), total_quantity: book.placements.reduce((sum, p) => sum + p.quantity, 0) }));
  const clone = value => JSON.parse(JSON.stringify(value));
  window.__testCalls = [];
  window.__session = { configured: false, unlocked: false, retry_after_seconds: 0 };
  let pin;
  window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
    window.__testCalls.push(command);
    if (command === 'session_status') return clone(window.__session);
    if (command === 'create_management_pin') {
      if (!/^[0-9]{4,8}$/.test(args.pin) || args.pin !== args.confirmation) throw 'I PIN non coincidono.';
      pin = args.pin; window.__session.configured = true; window.__session.unlocked = true; return clone(window.__session);
    }
    if (command === 'unlock_management') {
      if (args.pin !== pin) throw 'PIN non corretto.';
      window.__session.unlocked = true; return clone(window.__session);
    }
    if (command === 'lock_management') { window.__session.unlocked = false; return clone(window.__session); }
    if (command === 'recent_activity') return [{ id: 1, timestamp: '2026-10-10 10:00:00', action: 'book_create', description: 'Aggiunto libro di prova' }];
    if (command === 'backup_status') return { directory: 'C:/test/backups', error: null };
    if (command === 'list_trash') return clone(books(true));
    if (['merge_books','create_book','update_book','delete_books','move_books','restore_trash','purge_trash','empty_trash','change_management_pin','touch_management'].includes(command) && !window.__session.unlocked) throw 'Per modificare il catalogo devi sbloccare la modalità Gestione.';
    if (command === 'touch_management') return;
    if (command === 'change_management_pin') {
      if (args.current !== pin) throw 'PIN non corretto.';
      if (args.pin !== args.confirmation) throw 'I PIN non coincidono.';
      pin = args.pin; return;
    }
    if (command === 'delete_books' || command === 'restore_trash') {
      for (const book of data.filter(book => args.ids.includes(book.id))) book.deleted_at = command === 'delete_books' ? '2026-10-10 10:00:00' : null;
      return;
    }
    if (command === 'purge_trash' || command === 'empty_trash') {
      if (command === 'empty_trash' && args.confirmation !== 'SVUOTA') throw 'Conferma richiesta';
      for (let index = data.length - 1; index >= 0; index--) if (data[index].deleted_at && (command === 'empty_trash' || args.ids.includes(data[index].id))) data.splice(index, 1);
      return;
    }
    if (command === 'get_stats') return { titles: data.length, volumes: books().reduce((sum, b) => sum + b.total_quantity, 0), locations: 3, isbn_present: books().filter(b => b.isbn).length };
    if (command === 'list_books' || command === 'recent_books') return clone(books());
    if (command === 'list_genres') return [...new Set(data.map(b => b.genre).filter(Boolean))];
    if (command === 'list_locations') return [1, 2, 3].map(id => ({ id, name: 'Sala ' + String.fromCharCode(64 + id), description: '', sort_order: id, book_count: data.filter(b => b.placements.some(p => p.location_id === id)).length, volume_count: data.flatMap(b => b.placements).filter(p => p.location_id === id).reduce((sum, p) => sum + p.quantity, 0) }));
    if (command === 'get_book') return clone(books().find(b => b.id === args.id));
    if (command === 'merge_books') {
      window.__mergeInput = clone(args.input);
      const first = data.find(b => b.id === args.input.first_id), second = data.find(b => b.id === args.input.second_id);
      const placements = new Map();
      for (const p of [...first.placements, ...second.placements]) placements.set(p.location_id, { ...p, quantity: (placements.get(p.location_id)?.quantity || 0) + p.quantity });
      const fields = Object.fromEntries(Object.entries(args.input.choices).map(([field, id]) => [field, data.find(b => b.id === id)[field]]));
      Object.assign(first, fields, { placements: [...placements.values()] });
      data.splice(data.indexOf(second), 1);
      return first.id;
    }
    throw new Error('Unexpected native call: ' + command);
  } };
})()`;

(async () => {
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    browser = spawn(browserPath, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { windowsHide: true, stdio: "ignore" });
    let spawnError;
    browser.on("error", error => { spawnError = error; });
    const activePort = path.join(profile, "DevToolsActivePort");
    const deadline = Date.now() + 15000;
    while (!fs.existsSync(activePort)) { if (spawnError) throw spawnError; if (Date.now() > deadline) throw new Error("Edge did not start its temporary test profile"); await pause(100); }
    const debugPort = fs.readFileSync(activePort, "utf8").split(/\r?\n/)[0];
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    const target = targets.find(target => target.type === "page");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
    socket.addEventListener("message", event => {
      const message = JSON.parse(event.data);
      const handler = pending.get(message.id);
      if (!handler) return;
      clearTimeout(handler.timeout); pending.delete(message.id);
      if (message.error) handler.reject(new Error(message.error.message)); else handler.resolve(message.result);
    });
    await cdp("Page.enable");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source: mockNative });
    await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}` });
    await waitFor(`document.querySelector('.hero h1')?.textContent === 'ShelfDesk'`);
    await waitFor(`window.__testCalls.includes('get_stats') && window.__testCalls.includes('list_genres')`);
    await waitFor(`document.querySelector('.activity-list')?.textContent.includes('Aggiunto libro di prova')`);
    await cdp("Page.bringToFront");
    await key("k", "KeyK", 75, 2);
    await waitFor(`!!document.querySelector('.catalog-layout') && document.activeElement?.getAttribute('aria-label') === 'Ricerca nel catalogo' && document.querySelectorAll('.catalog-table-wrap tbody tr').length === 4`);
    assert.equal(await evaluate(`document.querySelectorAll('.global-search input, .catalog-main .search-box input').length`), 1);
    await input('[aria-label="Ricerca nel catalogo"]', "Ravasi");
    await waitFor(`document.querySelectorAll('.catalog-table-wrap tbody tr').length === 2`);
    await click('[aria-label="Cancella ricerca"]');
    await waitFor(`document.querySelectorAll('.catalog-table-wrap tbody tr').length === 4`);
    assert.equal(await evaluate(`document.querySelector('.table-actions>span').textContent`), "4 titoli trovati · 8 volumi fisici");
    console.log("PASS ricerca unica, Ctrl+K, cancellazione query e conteggi");

    await button("Altri filtri");
    await input('input[list="catalog-authors"]', "Ravasi");
    await input('input[list="catalog-publishers"]', "San Paolo");
    await input('.year-range .field:first-child input', "2000");
    await input('.year-range .field:last-child input', "2010");
    await checkbox("Includi anno N/D");
    await waitFor(`document.querySelectorAll('.catalog-table-wrap tbody tr').length === 1`);
    assert.equal(await evaluate(`document.querySelector('.table-actions>span').textContent`), "1 titoli trovati · 2 volumi fisici");
    assert.equal(await evaluate(`document.querySelectorAll('#catalog-authors option').length`), 2);
    await click('[aria-label="Rimuovi filtro Autore: Ravasi"]');
    await waitFor(`!document.querySelector('[aria-label="Rimuovi filtro Autore: Ravasi"]') && !!document.querySelector('[aria-label="Rimuovi filtro Editore: San Paolo"]')`);
    await button("Azzera filtri");
    await waitFor(`document.querySelectorAll('.catalog-table-wrap tbody tr').length === 4 && !document.querySelector('.active-filters')`);
    await key("Escape", "Escape", 27);
    await waitFor(`!document.querySelector('#catalog-advanced-filters')`);
    await button("Altri filtri");
    await checkbox("Autore mancante");
    await waitFor(`document.querySelectorAll('.catalog-table-wrap tbody tr').length === 1 && document.querySelector('.catalog-title-button').textContent === 'Zeta'`);
    await button("Azzera filtri");
    await key("Escape", "Escape", 27);
    await input('[aria-label="Ordina"]', "title_desc");
    await waitFor(`document.querySelector('.catalog-title-button')?.textContent === 'Zeta'`);
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.catalog-table-wrap th')).position`), "sticky");
    console.log("PASS filtri combinati, autocomplete, chip, azzera, dati mancanti e ordinamento");

    assert.equal(await evaluate(`document.querySelector('.management-indicator>span').textContent`), 'CONSULTAZIONE');
    await button('Nuovo libro');
    await waitFor(`document.querySelector('.modal h2')?.textContent === 'Crea PIN gestione'`);
    assert.ok((await evaluate(`document.querySelector('.pin-form .hint').textContent`)).includes('Per modificare il catalogo'));
    assert.equal(await evaluate(`document.querySelector('[name="management-pin"]').type`), 'password');
    fs.writeFileSync(screenshot.replace('.png', '-pin.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await input('[name="management-pin"]', '123456');
    await input('[name="management-confirmation"]', '654321');
    await button('Crea PIN e sblocca');
    await waitFor(`document.querySelector('.pin-form [role="alert"]')?.textContent.includes('non coincidono')`);
    await input('[name="management-confirmation"]', '123456');
    await button('Crea PIN e sblocca');
    await waitFor(`!document.querySelector('.modal') && document.querySelector('.management-indicator>span').textContent === 'GESTIONE'`);
    await button('Blocca');
    await waitFor(`document.querySelector('.management-indicator>span').textContent === 'CONSULTAZIONE'`);
    await button('Sblocca gestione');
    await waitFor(`document.querySelector('.modal h2')?.textContent === 'Sblocca gestione'`);
    await input('[name="management-pin"]', '000000');
    await button('Sblocca gestione');
    await waitFor(`document.querySelector('.pin-form [role="alert"]')?.textContent === 'PIN non corretto.'`);
    await input('[name="management-pin"]', '123456');
    await button('Sblocca gestione');
    await waitFor(`!document.querySelector('.modal') && document.querySelector('.management-indicator>span').textContent === 'GESTIONE'`);
    console.log('PASS consultazione, azione bloccata, creazione PIN mascherato, conferma, lock e PIN errato/corretto');

    await click('[aria-label="Seleziona Bibbia"]');
    await click('[aria-label="Seleziona Atlante"]');
    await waitFor(`document.querySelector('.selection-count')?.textContent.startsWith('2 selezionati')`);
    await button("Commento");
    await waitFor(`document.querySelector('.detail-book-heading h2')?.textContent === 'Commento'`);
    assert.equal(await evaluate(`document.querySelectorAll('.catalog-table-wrap tbody input:checked').length`), 2);
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.detail-panel')).display !== 'none'`), true);
    assert.equal(await evaluate(`document.querySelector('.detail-book-icon').getBoundingClientRect().height`), 40);
    const capture = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(screenshot, Buffer.from(capture.data, "base64"));
    await button("Unisci record");
    await waitFor(`document.querySelectorAll('.merge-comparison tbody tr').length === 7`);
    await click('[aria-label="Titolo: conserva record B"]');
    await click('[aria-label="Genere: conserva record B"]');
    await button("Rivedi e conferma");
    await waitFor(`!!document.querySelector('.merge-summary')`);
    assert.ok((await evaluate(`document.querySelector('.merge-placements').textContent`)).includes("3 volumi fisici"));
    await button("Unisci record");
    await waitFor(`!document.querySelector('.modal') && document.querySelector('.detail-book-heading h2')?.textContent === 'Atlante' && document.querySelectorAll('.catalog-table-wrap tbody tr').length === 3`);
    assert.equal(await evaluate(`document.querySelector('.table-actions>span').textContent`), "3 titoli trovati · 8 volumi fisici");
    assert.equal(await evaluate(`document.querySelector('.selection-count').textContent`), "1 selezionato");
    assert.deepEqual(await evaluate(`window.__mergeInput.choices`), { title: 2, author: 1, publisher: 1, year: 1, genre: 2, isbn: 1, notes: 1 });
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.detail-panel .placement-chip b')].map(element => Number(element.textContent))`), [2, 1]);
    console.log("PASS selezione persistente, dettagli compatti, confronto/ conferma merge e quantità");

    await button('Elimina');
    await waitFor(`document.querySelector('.modal h2')?.textContent === 'Conferma eliminazione'`);
    assert.ok((await evaluate(`document.querySelector('.dialog-text').textContent`)).includes('Cestino'));
    // The backend can expire while a dialog is open; React must recover via unlock.
    await evaluate(`window.__session.unlocked = false`);
    await button('Elimina');
    await waitFor(`document.querySelector('.pin-form') && document.querySelectorAll('.modal').length === 2`);
    await input('[name="management-pin"]', '123456');
    await button('Sblocca gestione');
    await waitFor(`!document.querySelector('.pin-form') && document.querySelectorAll('.modal').length === 1`);
    await button('Elimina');
    await waitFor(`!document.querySelector('.modal') && document.querySelectorAll('.catalog-table-wrap tbody tr').length === 2`);
    await button('Cestino');
    await waitFor(`document.querySelector('.content h1')?.textContent === 'Cestino' && document.querySelectorAll('.data-table tbody tr').length === 1`);
    assert.ok((await evaluate(`document.querySelector('.data-table tbody').textContent`)).includes('3 volumi'));
    await button('Ripristina');
    await waitFor(`document.querySelector('.content h3')?.textContent === 'Il Cestino è vuoto'`);
    await button('Catalogo');
    await waitFor(`document.querySelectorAll('.catalog-table-wrap tbody tr').length === 3`);
    await button('Atlante');
    await waitFor(`document.querySelector('.detail-book-heading h2')?.textContent === 'Atlante'`);
    await evaluate(`document.querySelector('.detail-actions .danger-soft').click()`);
    await button('Elimina');
    await waitFor(`!document.querySelector('.modal')`);
    await button('Cestino');
    await waitFor(`document.querySelectorAll('.data-table tbody tr').length === 1`);
    fs.writeFileSync(screenshot.replace('.png', '-trash.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await button('Elimina definitivamente');
    await waitFor(`document.querySelector('.modal h2')?.textContent === 'Elimina definitivamente'`);
    assert.equal(await evaluate(`window.__testCalls.filter(command => command === 'purge_trash').length`), 0);
    await button('Conferma eliminazione definitiva');
    await waitFor(`!document.querySelector('.modal') && document.querySelector('.content h3')?.textContent === 'Il Cestino è vuoto'`);
    await button('Catalogo');
    await waitFor(`document.querySelectorAll('.catalog-table-wrap tbody tr').length === 2`);
    await button('Zeta');
    await waitFor(`document.querySelector('.detail-book-heading h2')?.textContent === 'Zeta'`);
    await evaluate(`document.querySelector('.detail-actions .danger-soft').click()`);
    await button('Elimina');
    await waitFor(`!document.querySelector('.modal')`);
    await button('Cestino');
    await waitFor(`document.querySelectorAll('.data-table tbody tr').length === 1`);
    await button('Svuota cestino');
    await waitFor(`document.querySelector('.modal h2')?.textContent === 'Svuota cestino'`);
    assert.equal(await evaluate(`document.querySelector('.modal .danger').disabled`), true);
    await input('.modal input', 'SVUOTA');
    await button('Svuota definitivamente');
    await waitFor(`!document.querySelector('.modal') && document.querySelector('.content h3')?.textContent === 'Il Cestino è vuoto'`);
    console.log('PASS scadenza sessione durante una conferma, soft-delete, ripristino quantità e conferma forte svuota');

    await button('Informazioni');
    await waitFor(`!!document.querySelector('.security-section')`);
    await button('Cambia PIN gestione');
    await waitFor(`document.querySelector('.modal h2')?.textContent === 'Cambia PIN gestione'`);
    await input('.pin-form input:not([name])', '123456');
    await input('[name="management-pin"]', '87654321');
    await input('[name="management-confirmation"]', '87654321');
    await button('Salva nuovo PIN');
    await waitFor(`!document.querySelector('.modal')`);
    await button('Blocca');
    await waitFor(`!document.querySelector('.security-section')`);
    await button('Sblocca gestione');
    await input('[name="management-pin"]', '87654321');
    await button('Sblocca gestione');
    await waitFor(`!!document.querySelector('.security-section') && !document.querySelector('.modal')`);
    await cdp('Page.reload');
    // Simulate a new native process: the in-memory fixture starts locked on reload.
    await waitFor(`document.querySelector('.management-indicator>span')?.textContent === 'CONSULTAZIONE' && !!document.querySelector('.hero')`);
    console.log('PASS cambio PIN solo in gestione e avvio interfaccia in consultazione');
    await button("Informazioni");
    await waitFor("!!document.querySelector('#language')");
    await input("#language", "en");
    await waitFor("document.documentElement.lang === 'en' && !!document.querySelector('.hero')");
    await button("Catalog");
    await waitFor("document.querySelector('.page-head h1')?.textContent === 'Catalog'");
    await button("About");
    await waitFor("document.querySelector('#language')?.value === 'en'");
    await input("#language", "it");
    await waitFor("document.documentElement.lang === 'it' && !!document.querySelector('.hero')");
    console.log("PASS English and Italian switching, persistence and catalog navigation");
    console.log(`SCREENSHOT ${screenshot}`);
  } catch (error) {
    if (socket?.readyState === WebSocket.OPEN) {
      console.error("UI state:", await evaluate(`({ page: document.querySelector('.content h1')?.textContent, focus: document.activeElement?.outerHTML, rows: document.querySelectorAll('.catalog-table-wrap tbody tr').length, calls: window.__testCalls, alerts: [...document.querySelectorAll('.toast')].map(element => element.textContent) })`).catch(() => null));
    }
    throw error;
  } finally {
    if (socket?.readyState === WebSocket.OPEN) { try { await cdp("Browser.close"); } catch {} socket.close(); }
    if (browser && browser.exitCode == null) {
      await Promise.race([new Promise(resolve => browser.once("exit", resolve)), pause(3000)]);
      if (browser.exitCode == null) browser.kill();
    }
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.isAbsolute(profile) && profile.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(profile).startsWith("catalogo-ui-test-"));
    for (let attempt = 0; attempt < 4; attempt++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch (error) { if (attempt === 3) throw error; await pause(250); }
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
