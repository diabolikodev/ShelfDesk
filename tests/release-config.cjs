const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const config = JSON.parse(read('src-tauri/tauri.conf.json'));

test('release identity and data namespace stay stable; installer assets use only the neutral book icon', () => {
  assert.equal(config.identifier, 'dev.diaboliko.shelfdesk');
  assert.equal(config.productName, 'ShelfDesk');
  assert.equal(config.version, '1.0.0');
  assert.equal(config.bundle.publisher, 'Diaboliko');
  assert.deepEqual(config.bundle.targets, ['msi', 'nsis']);
  for (const icon of [...config.bundle.icon, config.bundle.windows.nsis.installerIcon, config.bundle.windows.nsis.uninstallerIcon]) {
    assert.ok(icon.startsWith('icons/')); assert.ok(!icon.includes('diaboliko')); assert.ok(fs.existsSync(path.join(root, 'src-tauri', icon)));
  }
  assert.equal(config.app.windows[0].maximized, true);
  assert.equal(config.app.windows[0].fullscreen, false);
  assert.equal(config.app.windows[0].resizable, true);
});

test('uninstaller offers no data deletion and has no recursive AppData deletion path', () => {
  const template = read('src-tauri/' + config.bundle.windows.nsis.template);
  assert.ok(!template.includes('DeleteAppDataCheckbox'));
  assert.ok(!template.includes('$(deleteAppData)'));
  assert.doesNotMatch(template, /(?:RmDir|Delete)\s+[^\n]*\$(?:LOCAL)?APPDATA/i);
  assert.match(template, /StrCpy \$LibraryAutostartState \$\{BST_UNCHECKED\}/);
  assert.match(template, /MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateOrUpdateDesktopShortcut/);
  assert.match(template, /MUI_FINISHPAGE_RUN_FUNCTION RunMainBinary/);
  assert.equal(JSON.parse(read('package.json')).devDependencies['@tauri-apps/cli'], '2.12.1');
});

test('both installers use one stable startup name and define removal without touching catalog data', () => {
  const hooks = read('src-tauri/windows/hooks.nsh'), wix = read('src-tauri/windows/autostart.wxs');
  assert.ok(hooks.includes('LIBRARY_STARTUP_NAME "' + config.identifier + '"'));
  assert.ok(wix.includes("<Condition>SHELFDESK_AUTOSTART = 1</Condition>"));
  assert.ok(wix.includes('Name="' + config.identifier + '"'));
  assert.ok(hooks.includes('NSIS_HOOK_POSTUNINSTALL'));
  assert.match(hooks, /DeleteRegValue HKCU "\$\{LIBRARY_RUN_KEY\}" "\$\{LIBRARY_STARTUP_NAME\}"/);
  assert.doesNotMatch(hooks + wix, /catalogo-biblioteca\.db|management-pin\.hash|RmDir|RemoveFile/);
});
