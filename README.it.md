<img src="docs/banner.svg" width="100%" alt="ShelfDesk by Diaboliko">

<p align="center">
  <a href="https://github.com/diabolikodev/ShelfDesk/releases/latest"><img src="https://img.shields.io/badge/version-1.0.0-1c5694" alt="v1.0.0"></a>
  <img src="https://img.shields.io/badge/Windows-x64-1c5694" alt="Windows x64">
  <img src="https://img.shields.io/badge/languages-EN_%2F_IT-18695d" alt="EN / IT">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-b9701d" alt="MIT"></a>
</p>

# ShelfDesk

[English](README.md) · **Italiano**

ShelfDesk è un’app per Windows dedicata alle piccole biblioteche e alle collezioni personali. Registra un titolo una sola volta, distribuisci le copie su più scaffali e ritrovale quando ti servono. Il catalogo resta sul computer in un database SQLite. Puoi usarlo senza account.

[**Scarica per Windows x64**](https://github.com/diabolikodev/ShelfDesk/releases/download/v1.0.0/ShelfDesk_1.0.0_x64-setup.exe) · [Installer MSI e codici SHA-256](https://github.com/diabolikodev/ShelfDesk/releases/latest)

Al primo avvio ShelfDesk usa l’italiano se è la lingua del sistema, altrimenti l’inglese. Cambia la lingua da **Informazioni → Lingua**. La scelta resta salvata sul PC.

![Schermata iniziale di ShelfDesk con libri e collocazioni di esempio](docs/home.png)

## Crea il primo catalogo

1. Seleziona **Sblocca gestione** e crea un PIN da 4 a 8 cifre. Il catalogo iniziale è vuoto e l’app si apre in modalità consultazione.
2. Apri **Collocazioni → Nuova collocazione** e assegna un nome a uno scaffale o a una stanza, per esempio `Studio`.
3. Vai in **Catalogo → Nuovo libro** e aggiungi il primo titolo. Se assegni due copie a `Studio` e una a un’altra collocazione, vedrai un titolo e tre volumi.
4. Premi **Ctrl+K** per cercare per titolo, autore, editore o ISBN. Puoi restringere i risultati per collocazione, genere, anno o campi mancanti.

Puoi anche unire schede duplicate, spostare più libri insieme, recuperare elementi dal **Cestino** ed esportare in CSV o PDF l’intero catalogo, una collocazione o una selezione.

![Catalogo e collocazioni delle copie](docs/catalog-it.png)

## Importa un foglio di calcolo

Scarica il [modello CSV vuoto](examples/template-import.csv), conserva le intestazioni e apri il file in **Importa**. Nell’anteprima puoi correggere le righe prima di salvarle.

- Inserisci il titolo in `Titolo`. Se lasci vuota la colonna `Quantità`, il programma conta una copia.
- La collocazione viene letta da `Libreria`. Se la cella è vuota, il programma cerca il valore in `Scaffale`. Puoi anche scegliere una sola destinazione per tutte le righe.
- Per gli ISBN duplicati la scelta iniziale è **Salta**. Seleziona **Aggiungi copia** per aumentare la quantità o **Importa come nuovo record** per conservare una scheda separata.

## Dati locali e backup

ShelfDesk salva `catalogo-biblioteca.db`, `management-pin.hash` e la cartella `backups` in `%APPDATA%\dev.diaboliko.shelfdesk\`. Il PIN controlla le modifiche dall’app. I file del database e dei backup sono in chiaro. La gestione si blocca a ogni riavvio e dopo 15 minuti di inattività.

Al primo avvio della giornata ShelfDesk crea una copia locale e conserva gli ultimi 30 backup giornalieri. Usa **Backup → Crea backup** per salvare una copia su un altro disco. Per mantenere tutte le collocazioni e le quantità usa il backup del database. Il CSV raggruppa le collocazioni di ogni titolo.

Nelle segnalazioni e nelle proposte di modifica usa dati fittizi. Evita di condividere cataloghi reali, esportazioni, schermate con informazioni personali o file del PIN.

## Avvio dai sorgenti

Su Windows 10 o 11 installa Node.js 22 o 24 con npm, Rust stabile tramite rustup, Visual Studio Build Tools 2022 con **Sviluppo di applicazioni desktop con C++** e Microsoft Edge WebView2 Runtime.

```powershell
npm ci
npm run tauri:dev
```

L’app usa Tauri 2, React, TypeScript, Vite e SQLite. Il comando Tauri avvia anche la parte nativa che gestisce il database e le finestre di selezione dei file.

## Test e compilazione

```powershell
npm test
npm run build
node tests/catalog-ui.cjs
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

Il test dell’interfaccia usa Edge in modalità invisibile e dati simulati. L’ultimo comando genera gli installer NSIS e MSI senza firma digitale in `src-tauri/target/release/bundle/`. Scegli un solo formato per PC. L’avvio all’accesso a Windows è disattivato per impostazione predefinita. Puoi attivarlo nell’installer EXE. La disinstallazione conserva i dati locali.

Per i dettagli tecnici consulta [Architettura e verifiche di rilascio](docs/ARCHITECTURE.md) in inglese.

[Novità](CHANGELOG.md) · [Segnalazioni di sicurezza](SECURITY.md)

## Licenza

[MIT](LICENSE) © 2026 [Diaboliko](https://diaboliko.dev). Il template NSIS personalizzato conserva la [licenza degli autori di Tauri](src-tauri/windows/LICENSE-tauri-MIT).
