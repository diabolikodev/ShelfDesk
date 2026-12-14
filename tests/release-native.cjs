// Native release verification. Only the feature-gated example can choose a test
// namespace. The distributed executable has no environment/path override.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const reportPath = path.join(root, 'src-tauri/target/release-verification.json');
const probe = path.join(root, 'src-tauri/target/release/examples/release-verification.exe');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const testPin = '482917';
let windowHandle = '0';
let processHandle, socket, sequence = 0;
const pending = new Map();

function windowAction(action = 'state') {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', path.join(__dirname, 'release-window.ps1'), '-AppProcessId', String(processHandle.pid), '-WindowHandle', windowHandle, '-Action', action], { windowsHide: true, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  const state = JSON.parse(result.stdout.replace(/^\uFEFF/, ''));
  windowHandle = state.handle;
  return state;
}
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
const invoke = (command, args = {}) => evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`);
async function waitFor(predicate, description) {
  const deadline = Date.now() + 25000;
  do { try { if (await predicate()) return; } catch {} await pause(150); } while (Date.now() < deadline);
  throw new Error('Timeout: ' + description);
}
async function launch(fixture) {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  windowHandle = '0';
  processHandle = spawn(fixture.executable, [], { windowsHide: false, stdio: 'ignore', env: {
    ...process.env, CATALOGO_RELEASE_TEST_ID: fixture.id,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  } });
  let launchError;
  processHandle.on('error', error => { launchError = error; });
  let target;
  await waitFor(async () => {
    if (launchError) throw launchError;
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = targets.find(target => target.type === 'page');
    return !!target;
  }, 'WebView2 di test');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data), handler = pending.get(message.id);
    if (!handler) return;
    clearTimeout(handler.timer); pending.delete(message.id);
    message.error ? handler.reject(new Error(message.error.message)) : handler.resolve(message.result);
  });
  try { await waitFor(() => evaluate(`!!document.querySelector('.management-indicator') && !!window.__TAURI_INTERNALS__`), 'interfaccia nativa'); }
  catch (error) { console.error('Native page:', await evaluate(`({url: location.href, title: document.title, text: document.body?.textContent?.slice(0,1200), native: !!window.__TAURI_INTERNALS__})`).catch(() => null)); throw error; }
  const status = await invoke('backup_status');
  assert.equal(path.resolve(status.directory).toLowerCase(), path.join(fixture.dataDirectory, 'backups').toLowerCase());
  assert.ok(fs.existsSync(path.join(fixture.dataDirectory, 'catalogo-biblioteca.db')));
  return processHandle;
}
async function close() {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  for (const { timer } of pending.values()) clearTimeout(timer);
  pending.clear();
  if (processHandle && processHandle.exitCode === null) {
    try { windowAction('close'); } catch {}
    await waitFor(() => processHandle.exitCode !== null, 'chiusura app di test').catch(() => processHandle.kill());
  }
}
function backupChecksums(fixture) {
  const directory = path.join(fixture.dataDirectory, 'backups');
  return Object.fromEntries(fs.readdirSync(directory).filter(name => name.endsWith('.db')).sort().map(name => [name, hash(path.join(directory, name))]));
}
async function prepare() {
  assert.ok(fs.existsSync(probe), 'Compilare prima l\'example release-verification');
  const id = String(Date.now());
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogo-release-test-'));
  const appId = 'dev.diaboliko.shelfdesk.release-test-' + id;
  const fixture = { id, directory, appId, dataDirectory: path.join(process.env.APPDATA, appId),
    localDirectory: path.join(process.env.LOCALAPPDATA, appId), installDirectory: path.join(directory, 'installed') };
  fixture.executable = path.join(fixture.installDirectory, 'shelfdesk.exe');
  assert.ok(!fs.existsSync(fixture.dataDirectory) && !fs.existsSync(fixture.localDirectory));
  fs.mkdirSync(fixture.installDirectory);
  fs.copyFileSync(probe, fixture.executable);
  let prepared = false;
  try {
    await launch(fixture);
    const session = await invoke('session_status');
    assert.equal(session.unlocked, false); assert.equal(session.configured, false);
    await invoke('create_management_pin', { pin: testPin, confirmation: testPin });
    const a = await invoke('create_location', { name: 'Sala di verifica A', description: 'Fixture temporanea' });
    const b = await invoke('create_location', { name: 'Sala di verifica B', description: '' });
    const base = { author: 'Autore di verifica', publisher: 'Editore', year: 2026, genre: 'Verifica release', isbn: '', notes: 'Solo dati temporanei' };
    await invoke('create_book', { input: { ...base, title: 'Libro di verifica A', placements: [{ location_id: a, quantity: 2 }, { location_id: b, quantity: 3 }] } });
    await invoke('create_book', { input: { ...base, title: 'Libro di verifica B', placements: [{ location_id: b, quantity: 4 }] } });
    fixture.books = await invoke('list_books'); fixture.locations = await invoke('list_locations'); fixture.stats = await invoke('get_stats');
    fixture.details = await Promise.all(fixture.books.map(book => invoke('get_book', { id: book.id })));
    const manual = path.join(directory, 'backup-manuale.db');
    await invoke('backup_database', { destination: manual });
    fs.copyFileSync(manual, path.join(fixture.dataDirectory, 'backups', 'verifica-manuale.db'));
    fixture.pinChecksum = hash(path.join(fixture.dataDirectory, 'management-pin.hash'));
    fixture.backups = backupChecksums(fixture);
    fixture.window = windowAction();
    assert.equal(fixture.window.maximized, true);
    windowAction('minimize');
    await waitFor(() => windowAction().minimized, 'minimizzazione finestra');
    const second = spawn(fixture.executable, [], { windowsHide: true, stdio: 'ignore', env: { ...process.env, CATALOGO_RELEASE_TEST_ID: fixture.id } });
    await waitFor(() => second.exitCode !== null, 'secondo processo termina');
    assert.equal(second.exitCode, 0);
    await waitFor(() => !windowAction().minimized, 'ripristino finestra');
    const restored = windowAction();
    assert.equal(restored.handle, fixture.window.handle); assert.equal(restored.minimized, false); assert.equal(restored.visible, true);
    assert.equal(restored.foreground, true, "Windows did not grant foreground focus to the restored window");
    fixture.singleInstance = { sameWindow: true, restored: true, foreground: true, secondExitCode: second.exitCode };
    await close();
    fs.writeFileSync(reportPath, JSON.stringify(fixture, null, 2));
    prepared = true;
    console.log('PASS native: startup bloccato, dati/PIN/backup temporanei, massimizzazione e single-instance con foreground');
    console.log('Fixture conservata per la verifica dopo il build installer: ' + reportPath);
  } finally {
    await close();
    if (!prepared) { try { cleanup(fixture); } catch (error) { console.error('Temporary cleanup:', error.message); } }
  }
}
function cleanup(fixture) {
  for (const directory of [fixture.dataDirectory, fixture.localDirectory]) {
    assert.equal(path.basename(directory), fixture.appId);
    assert.ok(fixture.appId.startsWith('dev.diaboliko.shelfdesk.release-test-'));
    if (fs.existsSync(directory)) fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  assert.ok(path.resolve(fixture.directory).startsWith(path.resolve(os.tmpdir()) + path.sep));
  assert.ok(path.basename(fixture.directory).startsWith('catalogo-release-test-'));
  fs.rmSync(fixture.directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
async function verify() {
  const fixture = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(fixture.appId, 'dev.diaboliko.shelfdesk.release-test-' + fixture.id);
  assert.ok(path.resolve(fixture.directory).startsWith(path.resolve(os.tmpdir()) + path.sep));
  const installers = fs.readdirSync(path.join(root, 'src-tauri/target/release/bundle/nsis')).filter(name => name.endsWith('.exe'));
  assert.equal(installers.length, 1);
  const installer = path.join(root, 'src-tauri/target/release/bundle/nsis', installers[0]);
  const installResult = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', path.join(__dirname, 'release-installer.ps1'), '-Installer', installer, '-FixtureDirectory', fixture.directory], { windowsHide: true, encoding: 'utf8', timeout: 180000 });
  if (installResult.status !== 0) throw new Error(installResult.stderr || installResult.stdout);
  fixture.installer = JSON.parse(installResult.stdout.replace(/^\uFEFF/, ''));
  // The installer test has finished and removed only installed files. Recreate the
  // same directory with the isolated example to exercise the unchanged startup.
  fs.mkdirSync(fixture.installDirectory, { recursive: true }); fs.copyFileSync(probe, fixture.executable);
  try {
    await launch(fixture);
    assert.equal((await invoke('session_status')).unlocked, false);
    assert.deepEqual(await invoke('list_books'), fixture.books);
    assert.deepEqual(await Promise.all(fixture.books.map(book => invoke('get_book', { id: book.id }))), fixture.details);
    assert.deepEqual(await invoke('list_locations'), fixture.locations);
    assert.deepEqual(await invoke('get_stats'), fixture.stats);
    assert.equal(hash(path.join(fixture.dataDirectory, 'management-pin.hash')), fixture.pinChecksum);
    assert.deepEqual(backupChecksums(fixture), fixture.backups);
    assert.equal((await invoke('unlock_management', { pin: testPin })).unlocked, true);
    await invoke('lock_management');
    assert.equal((await invoke('session_status')).unlocked, false);
    fixture.persistence = { books: fixture.books.length, quantities: fixture.stats.volumes, pinUnchanged: true, backupsUnchanged: true, startupLocked: true };
    fs.writeFileSync(reportPath, JSON.stringify(fixture, null, 2));
    console.log('PASS native: reinstallazione/disinstallazione, dati/collocazioni/quantità/PIN/backup conservati, sessione bloccata');
    console.log(JSON.stringify(fixture.installer));
  } finally {
    await close();
    cleanup(fixture);
  }
}
(process.argv[2] === 'prepare' ? prepare() : verify()).catch(async error => { await close(); console.error(error); process.exitCode = 1; });
