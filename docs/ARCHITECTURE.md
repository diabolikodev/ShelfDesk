# Architecture and release checks

## Application

- React renders the desktop interface. `src/lib/api.ts` wraps Tauri commands. `src/lib/catalog.ts` handles filtering, sorting and duplicate suggestions.
- `src/lib/csv.ts` parses delimited files. `src/lib/import.ts` plans each row before submission. `src/lib/export.ts` prepares CSV and PDF output.
- Rust commands in `src-tauri/src/lib.rs` read and update SQLite. `security.rs` manages the PIN and session. `protection.rs` handles backups, recovery and trash operations.

## Languages

The typed dictionary in `src/lib/i18n.ts` maps Italian interface strings to English. Placeholders preserve user input. The system locale provides the initial choice and local storage saves an explicit preference. CSV imports accept both languages independently of the current UI.

## Catalog

A row in `books` describes a bibliographic record. A row in `locations` names a physical location. Each pair of book and location has one positive quantity in `book_locations`. Renaming a shelf preserves its assignments. The title count measures active records and the volume count sums their quantities.

The schema also includes `activity_log` and `settings`. The user interface reads the app identity from `appInfo` in `src/App.tsx`. Keep it consistent with the database defaults and Tauri configuration when changing the branding.

The management PIN hash is stored separately from SQLite. The app creates a safety copy before restoring a database or emptying the trash. A database backup contains catalog data and activity history, so use synthetic data for tests and issue reports.

## Windows packaging

Keep the identifier `dev.diaboliko.shelfdesk`, the WiX upgrade code and the startup component GUID stable across ShelfDesk updates. A separately distributed fork should use its own identity, installer identifiers and startup registration. Check both NSIS hooks and WiX configuration.

The NSIS template is derived from Tauri CLI 2.12.1 and carries its [original notice](../src-tauri/windows/LICENSE-tauri-MIT). Review template changes when upgrading the pinned CLI. Startup at sign-in is off by default. The NSIS checkbox remembers an explicit choice on reinstall. The MSI component requires the optional public property `SHELFDESK_AUTOSTART=1`.

### Optional native release test

Run this sequence in a disposable Windows test environment after installing the prerequisites in the [README](../README.md). The verification script can actually install and uninstall the NSIS build and modify Windows startup registration. It uses a separate test identifier for catalog and PIN data.

```powershell
npm ci
npm run build
cargo build --manifest-path src-tauri/Cargo.toml --release --example release-verification --features release-verification,tauri/custom-protocol
node tests/release-native.cjs prepare
npm run tauri:build
node tests/release-native.cjs verify
```

Check `src-tauri/target/release-verification.json` for the result. If the script detects an existing installation, it skips real installer maintenance and simulates replacement. Check the MSI package and actual Windows sign-in separately.
