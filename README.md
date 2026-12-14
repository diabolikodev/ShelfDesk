<img src="docs/banner.svg" width="100%" alt="ShelfDesk by Diaboliko">

<p align="center">
  <a href="https://github.com/diabolikodev/ShelfDesk/releases/latest"><img src="https://img.shields.io/badge/version-1.0.0-1c5694" alt="v1.0.0"></a>
  <img src="https://img.shields.io/badge/Windows-x64-1c5694" alt="Windows x64">
  <img src="https://img.shields.io/badge/languages-EN_%2F_IT-18695d" alt="EN / IT">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-b9701d" alt="MIT"></a>
</p>

# ShelfDesk

**English** · [Italiano](README.it.md)

ShelfDesk is a Windows desktop app for small libraries and personal collections. Keep a single record for a title, assign copies to different shelves, and see exactly where to find them. Your catalog lives in a local SQLite database. No account is required.

[**Download for Windows x64**](https://github.com/diabolikodev/ShelfDesk/releases/download/v1.0.0/ShelfDesk_1.0.0_x64-setup.exe) · [MSI installers and SHA-256 checksums](https://github.com/diabolikodev/ShelfDesk/releases/latest)

ShelfDesk starts in Italian on Italian systems and in English elsewhere. Switch languages under **About → Language**. Your choice is saved on this computer.

![ShelfDesk home screen with sample books and shelf locations](docs/home-en.png)

## Start a collection

1. Open **Unlock editing** and create a 4–8 digit PIN. A new catalog starts empty and opens in read-only mode.
2. In **Locations**, select **New location**. Give a shelf or room a name such as `Studio`.
3. Go to **Catalog → New book** to add your first title. Assign two copies to `Studio` and one to another shelf to see how ShelfDesk counts one title and three volumes.
4. Press **Ctrl+K** to find a book by title, author, publisher or ISBN. Use the filters to narrow the results by location, genre, year or missing fields.

You can merge duplicate records, move multiple books, restore items from **Trash** and export the catalog, a location or a selection as CSV or PDF.

![ShelfDesk catalog and copy locations](docs/catalog-en.png)

## Import a spreadsheet

Download the [empty CSV template](examples/template-import.en.csv), keep its English or Italian headers and open the file in **Import**. The preview lets you correct rows before saving.

- `Title` is the title. `Quantity` is the copy count and defaults to one.
- `Bookcase` sets the location. If its value is empty, the importer tries `Shelf`. You can also pick one destination for the whole import.
- Repeated ISBNs default to **Skip**. Choose **Add copies** to increase the count or **Import as a new record** to keep a separate entry.

## Local data and backups

ShelfDesk stores `catalogo-biblioteca.db`, `management-pin.hash` and the `backups` folder under `%APPDATA%\dev.diaboliko.shelfdesk\`. The PIN controls editing in the app. Database files and backups are unencrypted. Editing locks again on restart or after 15 minutes of inactivity.

The first launch each day creates a snapshot. ShelfDesk keeps the latest 30 daily snapshots. Use **Backup → Create backup** to save a separate copy on another drive. Use a database backup to preserve all placements and quantities. A CSV export combines locations for each title.

Keep real catalogs, exports, screenshots containing personal information and PIN files out of issues and pull requests.

## Run from source

For Windows 10/11, install Node.js 22 or 24 with npm, stable Rust via rustup, Visual Studio 2022 Build Tools with **Desktop development with C++**, and the Microsoft Edge WebView2 Runtime.

```powershell
npm ci
npm run tauri:dev
```

The desktop app uses Tauri 2, React, TypeScript, Vite and SQLite. Use the Tauri command for access to the database and native file dialogs.

## Test and build

```powershell
npm test
npm run build
node tests/catalog-ui.cjs
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

The UI test uses headless Edge and simulated data. The last command builds unsigned NSIS and MSI packages in `src-tauri/target/release/bundle/`. Use one installer format per computer. Startup at sign-in is off by default. You can enable it in the EXE installer. Uninstalling leaves local data in place.

See [Architecture and release checks](docs/ARCHITECTURE.md) for implementation details.

[Changelog](CHANGELOG.md) · [Report a security issue](SECURITY.md)

## License

[MIT](LICENSE) © 2026 [Diaboliko](https://diaboliko.dev). The customized NSIS template retains the [Tauri contributors’ license](src-tauri/windows/LICENSE-tauri-MIT).
