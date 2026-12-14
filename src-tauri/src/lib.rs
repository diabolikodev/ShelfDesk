use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, path::{Path, PathBuf}};
use tauri::{Manager, State};
mod security;
mod protection;
use security::*;
use protection::*;

#[derive(Clone)]
struct AppState {
    db_path: PathBuf,
    session: std::sync::Arc<std::sync::Mutex<Session>>,
    backup_error: Option<String>,
}

impl AppState {
    fn new(db_path: PathBuf) -> Result<Self, String> {
        let session = Session::load(&db_path.with_file_name("management-pin.hash"))?;
        Ok(Self { db_path, session: std::sync::Arc::new(session), backup_error: None })
    }
    fn security_path(&self) -> PathBuf { self.db_path.with_file_name("management-pin.hash") }
}

#[derive(Debug, Serialize)]
struct Stats {
    titles: i64,
    volumes: i64,
    locations: i64,
    isbn_present: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
struct BookRow {
    id: i64,
    title: String,
    author: Option<String>,
    publisher: Option<String>,
    year: Option<i64>,
    genre: Option<String>,
    isbn: Option<String>,
    notes: Option<String>,
    location_names: String,
    location_ids: Vec<i64>,
    total_quantity: i64,
    created_at: String,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
struct Placement {
    location_id: i64,
    location_name: String,
    quantity: i64,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
struct BookDetail {
    #[serde(flatten)]
    row: BookRow,
    placements: Vec<Placement>,
}

#[derive(Debug, Deserialize)]
struct MergeChoices {
    title: i64,
    author: i64,
    publisher: i64,
    year: i64,
    genre: i64,
    isbn: i64,
    notes: i64,
}

#[derive(Debug, Deserialize)]
struct MergeInput {
    first_id: i64,
    second_id: i64,
    choices: MergeChoices,
    expected: Vec<BookDetail>,
}

#[derive(Debug, Deserialize)]
struct PlacementInput {
    location_id: i64,
    quantity: i64,
}

#[derive(Debug, Deserialize)]
struct BookInput {
    title: String,
    author: String,
    publisher: String,
    year: Option<i64>,
    genre: String,
    isbn: String,
    notes: String,
    placements: Vec<PlacementInput>,
}

#[derive(Debug, Serialize)]
struct LocationRow {
    id: i64,
    name: String,
    description: Option<String>,
    sort_order: i64,
    book_count: i64,
    volume_count: i64,
    trash_volume_count: i64,
}

#[derive(Debug, Deserialize, Default, PartialEq)]
#[serde(rename_all = "lowercase")]
enum ImportAction {
    #[default]
    Skip,
    Copy,
    New,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ImportMode {
    Manual,
    Csv,
}

#[derive(Debug, Deserialize)]
struct ImportDestination {
    mode: ImportMode,
    location_name: String,
}

#[derive(Debug, Deserialize)]
struct ImportRow {
    key: i64,
    #[serde(default)]
    action: ImportAction,
    #[serde(default)]
    duplicate_ids: Vec<i64>,
    #[serde(default)]
    duplicate_row_keys: Vec<i64>,
    copy_book_id: Option<i64>,
    copy_row_key: Option<i64>,
    #[allow(dead_code)]
    number: Option<String>,
    title: String,
    author: Option<String>,
    publisher: Option<String>,
    year: Option<i64>,
    genre: Option<String>,
    isbn: Option<String>,
    location_name: String,
    quantity: i64,
    notes: Option<String>,
}

fn db(state: &State<AppState>) -> Result<Connection, String> {
    let conn = Connection::open(&state.db_path).map_err(|e| e.to_string())?;
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
        .map_err(|e| e.to_string())?;
    Ok(conn)
}

fn text_or_none(value: &str) -> Option<String> {
    let t = value.trim();
    if t.is_empty() || t.eq_ignore_ascii_case("n/d") || t.eq_ignore_ascii_case("nd") || t.eq_ignore_ascii_case("n/a") {
        None
    } else {
        Some(t.to_string())
    }
}

fn normalize_isbn(value: &str) -> Option<String> {
    let raw = value.trim();
    if raw.is_empty() || raw.eq_ignore_ascii_case("n/d") || raw.eq_ignore_ascii_case("nd") || raw.eq_ignore_ascii_case("n/a") {
        return None;
    }
    let cleaned: String = raw.chars().filter(|c| c.is_ascii_digit() || *c == 'X' || *c == 'x').collect();
    if cleaned.len() >= 10 { Some(cleaned.to_uppercase()) } else { Some(raw.to_string()) }
}

fn normalize_genre(value: &str) -> String {
    value.split('/').map(|part| part.trim().to_lowercase()).collect::<Vec<_>>().join(" / ")
}

fn query_genres(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn.prepare("SELECT genre FROM books WHERE deleted_at IS NULL AND genre IS NOT NULL AND trim(genre) <> '' ORDER BY id")
        .map_err(|e| e.to_string())?;
    let values = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(|e| e.to_string())?;
    let mut genres = BTreeMap::new();
    for value in values {
        let value = value.map_err(|e| e.to_string())?;
        let display = value.split('/').map(str::trim).collect::<Vec<_>>().join(" / ");
        genres.entry(normalize_genre(&value)).or_insert(display);
    }
    Ok(genres.into_values().collect())
}

#[tauri::command]
fn list_genres(state: State<AppState>) -> Result<Vec<String>, String> {
    query_genres(&db(&state)?)
}

fn init_database(path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let conn = Connection::open(path).map_err(|e| e.to_string())?;
    conn.execute_batch(
        r#"
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS books (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            author TEXT,
            publisher TEXT,
            year INTEGER,
            genre TEXT,
            isbn TEXT,
            notes TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_books_title ON books(title COLLATE NOCASE);
        CREATE INDEX IF NOT EXISTS idx_books_author ON books(author COLLATE NOCASE);
        CREATE INDEX IF NOT EXISTS idx_books_isbn ON books(isbn);

        CREATE TABLE IF NOT EXISTS locations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL COLLATE NOCASE UNIQUE,
            description TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS book_locations (
            book_id INTEGER NOT NULL,
            location_id INTEGER NOT NULL,
            quantity INTEGER NOT NULL CHECK(quantity > 0),
            PRIMARY KEY (book_id, location_id),
            FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE,
            FOREIGN KEY(location_id) REFERENCES locations(id) ON DELETE RESTRICT
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        "#,
    ).map_err(|e| e.to_string())?;

    let columns = conn.prepare("PRAGMA table_info(books)").map_err(|e| e.to_string())?
        .query_map([], |r| r.get::<_, String>(1)).map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
    if !columns.iter().any(|name| name == "deleted_at") {
        conn.execute("ALTER TABLE books ADD COLUMN deleted_at TEXT", []).map_err(|e| e.to_string())?;
    }
    conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_books_deleted_at ON books(deleted_at);
        CREATE TABLE IF NOT EXISTS activity_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL DEFAULT (datetime('now','localtime')),
            action TEXT NOT NULL,
            description TEXT NOT NULL
        );").map_err(|e| e.to_string())?;

    let defaults = [
        ("app_name", "ShelfDesk"),
        ("organization_name", "La mia biblioteca"),
        ("library_name", "Biblioteca"),
        ("developer_name", "Diaboliko"),
        ("developer_site", "https://diaboliko.dev"),
        ("export_title", "ShelfDesk"),
    ];
    for (key, value) in defaults {
        conn.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?1,?2)", params![key, value])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_stats(state: State<AppState>) -> Result<Stats, String> {
    let conn = db(&state)?;
    let titles = conn.query_row("SELECT COUNT(*) FROM books WHERE deleted_at IS NULL", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    let volumes = conn.query_row("SELECT COALESCE(SUM(bl.quantity),0) FROM book_locations bl JOIN books b ON b.id=bl.book_id WHERE b.deleted_at IS NULL", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    let locations = conn.query_row("SELECT COUNT(*) FROM locations", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    let isbn_present = conn.query_row("SELECT COUNT(*) FROM books WHERE deleted_at IS NULL AND isbn IS NOT NULL AND trim(isbn) <> '' AND lower(isbn) NOT IN ('n/d','nd')", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    Ok(Stats { titles, volumes, locations, isbn_present })
}

fn query_books(conn: &Connection, query: Option<String>, location_id: Option<i64>, genre: Option<String>, isbn_state: Option<String>, limit: Option<i64>) -> Result<Vec<BookRow>, String> {
    let sql = r#"
        SELECT b.id,b.title,b.author,b.publisher,b.year,b.genre,b.isbn,b.notes,
               COALESCE(group_concat(l.name, ' · '),''), COALESCE(SUM(bl.quantity),0), b.created_at,
               COALESCE(group_concat(l.id, ','),'')
        FROM books b
        LEFT JOIN book_locations bl ON bl.book_id=b.id
        LEFT JOIN locations l ON l.id=bl.location_id
        WHERE b.deleted_at IS NULL AND (?1 IS NULL OR lower(b.title) LIKE '%'||lower(?1)||'%' OR lower(COALESCE(b.author,'')) LIKE '%'||lower(?1)||'%' OR lower(COALESCE(b.isbn,'')) LIKE '%'||lower(?1)||'%' OR lower(COALESCE(b.publisher,'')) LIKE '%'||lower(?1)||'%')
          AND (?2 IS NULL OR EXISTS(SELECT 1 FROM book_locations x WHERE x.book_id=b.id AND x.location_id=?2))
          AND (?3 IS NULL OR b.genre IS NOT NULL)
          AND (?4 IS NULL
               OR (?4='present' AND b.isbn IS NOT NULL AND trim(b.isbn)<>'' AND lower(b.isbn) NOT IN ('n/d','nd'))
               OR (?4='missing' AND (b.isbn IS NULL OR trim(b.isbn)='' OR lower(b.isbn) IN ('n/d','nd'))))
        GROUP BY b.id
        ORDER BY b.title COLLATE NOCASE ASC
    "#;

    let q = query.filter(|s| !s.trim().is_empty());
    let g = genre.filter(|s| !s.trim().is_empty());
    let is = isbn_state.filter(|s| !s.trim().is_empty());
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let mapper = |r: &rusqlite::Row<'_>| -> rusqlite::Result<BookRow> {
        Ok(BookRow {
            id: r.get(0)?, title: r.get(1)?, author: r.get(2)?, publisher: r.get(3)?, year: r.get(4)?,
            genre: r.get(5)?, isbn: r.get(6)?, notes: r.get(7)?, location_names: r.get(8)?,
            total_quantity: r.get(9)?, created_at: r.get(10)?,
            location_ids: r.get::<_, String>(11)?.split(',').filter_map(|value| value.parse().ok()).collect(),
        })
    };
    let iter = stmt.query_map(params![q, location_id, g, is], mapper).map_err(|e| e.to_string())?;
    let mut rows = iter.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
    if let Some(genre) = g {
        let genre = normalize_genre(&genre);
        let prefix = format!("{genre} / ");
        rows.retain(|book| book.genre.as_deref().map(|value| {
            let value = normalize_genre(value);
            value == genre || value.starts_with(&prefix)
        }).unwrap_or(false));
    }
    if let Some(limit) = limit { rows.truncate(limit.max(0) as usize); }
    Ok(rows)
}

#[tauri::command]
fn list_books(state: State<AppState>, query: Option<String>, location_id: Option<i64>, genre: Option<String>, isbn_state: Option<String>) -> Result<Vec<BookRow>, String> {
    let conn = db(&state)?;
    query_books(&conn, query, location_id, genre, isbn_state, None)
}

#[tauri::command]
fn recent_books(state: State<AppState>, limit: i64) -> Result<Vec<BookRow>, String> {
    let conn = db(&state)?;
    let mut rows = query_books(&conn, None, None, None, None, None)?;
    rows.sort_by(|a,b| b.created_at.cmp(&a.created_at));
    rows.truncate(limit.max(0) as usize);
    Ok(rows)
}

#[tauri::command]
fn get_book(state: State<AppState>, id: i64) -> Result<BookDetail, String> {
    let conn = db(&state)?;
    load_book(&conn, id)
}

fn load_book(conn: &Connection, id: i64) -> Result<BookDetail, String> {
    let row = query_books(conn, None, None, None, None, None)?.into_iter().find(|b| b.id == id).ok_or("Libro non trovato")?;
    let mut stmt = conn.prepare("SELECT l.id,l.name,bl.quantity FROM book_locations bl JOIN locations l ON l.id=bl.location_id WHERE bl.book_id=?1 ORDER BY l.sort_order,l.name COLLATE NOCASE")
        .map_err(|e| e.to_string())?;
    let placements = stmt.query_map(params![id], |r| Ok(Placement { location_id:r.get(0)?, location_name:r.get(1)?, quantity:r.get(2)? }))
        .map_err(|e| e.to_string())?.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
    Ok(BookDetail { row, placements })
}

#[tauri::command]
fn merge_books(state: State<AppState>, input: MergeInput) -> Result<i64, String> {
    let _session = management(&state)?;
    if input.first_id == input.second_id { return Err("Seleziona due record diversi.".into()); }
    let mut conn = db(&state)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|e| e.to_string())?;
    let first = load_book(&tx, input.first_id)?;
    let second = load_book(&tx, input.second_id)?;
    if input.expected.len() != 2 || input.expected[0] != first || input.expected[1] != second {
        return Err("Uno dei record è cambiato. Riapri il confronto prima di confermare l'unione.".into());
    }
    let choose = |id| -> Result<&BookRow, String> {
        if id == input.first_id { Ok(&first.row) } else if id == input.second_id { Ok(&second.row) }
        else { Err("Scegli un valore dai due record confrontati per ogni campo.".into()) }
    };
    let fields = input.choices;
    let title = &choose(fields.title)?.title;
    if title.trim().is_empty() { return Err("Il titolo è obbligatorio.".into()); }
    let author = &choose(fields.author)?.author;
    let publisher = &choose(fields.publisher)?.publisher;
    let year = choose(fields.year)?.year;
    let genre = &choose(fields.genre)?.genre;
    let isbn = &choose(fields.isbn)?.isbn;
    let notes = &choose(fields.notes)?.notes;
    let mut quantities = BTreeMap::<i64, i64>::new();
    for placement in first.placements.iter().chain(second.placements.iter()) {
        let previous = quantities.get(&placement.location_id).copied().unwrap_or(0);
        let quantity = previous.checked_add(placement.quantity).ok_or("La quantità totale è troppo grande.")?;
        quantities.insert(placement.location_id, quantity);
    }
    tx.execute("UPDATE books SET title=?1,author=?2,publisher=?3,year=?4,genre=?5,isbn=?6,notes=?7,updated_at=datetime('now','localtime') WHERE id=?8",
        params![title, author, publisher, year, genre, isbn, notes, input.first_id]).map_err(|e| e.to_string())?;
    for (location_id, quantity) in quantities {
        tx.execute("INSERT INTO book_locations(book_id,location_id,quantity) VALUES(?1,?2,?3) ON CONFLICT(book_id,location_id) DO UPDATE SET quantity=excluded.quantity",
            params![input.first_id, location_id, quantity]).map_err(|e| e.to_string())?;
    }
    tx.execute("DELETE FROM books WHERE id=?1", params![input.second_id]).map_err(|e| e.to_string())?;
    log_activity(&tx, "book_merge", &format!("Uniti \"{}\" e \"{}\"", first.row.title, second.row.title))?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(input.first_id)
}

fn validate_book(input: &BookInput) -> Result<(), String> {
    if input.title.trim().is_empty() { return Err("Il titolo è obbligatorio.".into()); }
    if input.placements.is_empty() { return Err("Aggiungi almeno una collocazione.".into()); }
    if input.placements.iter().any(|p| p.quantity < 1) { return Err("La quantità deve essere almeno 1.".into()); }
    Ok(())
}

#[tauri::command]
fn create_book(state: State<AppState>, input: BookInput) -> Result<i64, String> {
    let _session = management(&state)?;
    validate_book(&input)?;
    let mut conn = db(&state)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO books(title,author,publisher,year,genre,isbn,notes) VALUES(?1,?2,?3,?4,?5,?6,?7)", params![input.title.trim(), text_or_none(&input.author), text_or_none(&input.publisher), input.year, text_or_none(&input.genre), normalize_isbn(&input.isbn), text_or_none(&input.notes)])
        .map_err(|e| e.to_string())?;
    let id = tx.last_insert_rowid();
    for p in input.placements { tx.execute("INSERT INTO book_locations(book_id,location_id,quantity) VALUES(?1,?2,?3)", params![id,p.location_id,p.quantity]).map_err(|e| e.to_string())?; }
    log_activity(&tx, "book_create", &format!("Aggiunto \"{}\"", input.title.trim()))?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
fn update_book(state: State<AppState>, id: i64, input: BookInput) -> Result<(), String> {
    let _session = management(&state)?;
    validate_book(&input)?;
    let mut conn = db(&state)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    load_book(&tx, id)?;
    let changed = tx.execute("UPDATE books SET title=?1,author=?2,publisher=?3,year=?4,genre=?5,isbn=?6,notes=?7,updated_at=datetime('now','localtime') WHERE id=?8", params![input.title.trim(), text_or_none(&input.author), text_or_none(&input.publisher), input.year, text_or_none(&input.genre), normalize_isbn(&input.isbn), text_or_none(&input.notes), id]).map_err(|e| e.to_string())?;
    if changed == 0 { return Err("Libro non trovato.".into()); }
    tx.execute("DELETE FROM book_locations WHERE book_id=?1", params![id]).map_err(|e| e.to_string())?;
    for p in input.placements { tx.execute("INSERT INTO book_locations(book_id,location_id,quantity) VALUES(?1,?2,?3)", params![id,p.location_id,p.quantity]).map_err(|e| e.to_string())?; }
    log_activity(&tx, "book_update", &format!("Modificato \"{}\"", input.title.trim()))?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_books(state: State<AppState>, ids: Vec<i64>) -> Result<(), String> {
    let _session = management(&state)?;
    let mut conn = db(&state)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for id in ids {
        let title: Option<String> = tx.query_row("SELECT title FROM books WHERE id=?1 AND deleted_at IS NULL", [id], |r| r.get(0)).optional().map_err(|e| e.to_string())?;
        if let Some(title) = title {
            tx.execute("UPDATE books SET deleted_at=datetime('now','localtime'),updated_at=datetime('now','localtime') WHERE id=?1", [id]).map_err(|e| e.to_string())?;
            log_activity(&tx, "book_trash", &format!("Inviato al Cestino \"{title}\""))?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn move_books(state: State<AppState>, ids: Vec<i64>, location_id: i64) -> Result<(), String> {
    let _session = management(&state)?;
    let mut conn = db(&state)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let exists: i64 = tx.query_row("SELECT COUNT(*) FROM locations WHERE id=?1", params![location_id], |r| r.get(0)).map_err(|e| e.to_string())?;
    if exists == 0 { return Err("Collocazione non trovata.".into()); }
    for id in ids {
        let book = load_book(&tx, id)?;
        let qty: i64 = tx.query_row("SELECT COALESCE(SUM(quantity),1) FROM book_locations WHERE book_id=?1", params![id], |r| r.get(0)).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM book_locations WHERE book_id=?1", params![id]).map_err(|e| e.to_string())?;
        tx.execute("INSERT INTO book_locations(book_id,location_id,quantity) VALUES(?1,?2,?3)", params![id,location_id,qty.max(1)]).map_err(|e| e.to_string())?;
        let name: String = tx.query_row("SELECT name FROM locations WHERE id=?1", [location_id], |r| r.get(0)).map_err(|e| e.to_string())?;
        log_activity(&tx, "book_move", &format!("Spostato \"{}\" in \"{name}\"", book.row.title))?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn list_locations(state: State<AppState>) -> Result<Vec<LocationRow>, String> {
    let conn = db(&state)?;

    let mut stmt = conn.prepare(r#"
        SELECT l.id,l.name,l.description,l.sort_order,
               COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bl.book_id END),
               COALESCE(SUM(CASE WHEN b.deleted_at IS NULL THEN bl.quantity ELSE 0 END),0),
               COALESCE(SUM(CASE WHEN b.deleted_at IS NOT NULL THEN bl.quantity ELSE 0 END),0)
        FROM locations l
        LEFT JOIN book_locations bl ON bl.location_id=l.id
        LEFT JOIN books b ON b.id=bl.book_id
        GROUP BY l.id
        ORDER BY l.sort_order,l.name COLLATE NOCASE
    "#).map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |r| {
            Ok(LocationRow {
                id: r.get(0)?,
                name: r.get(1)?,
                description: r.get(2)?,
                sort_order: r.get(3)?,
                book_count: r.get(4)?,
                volume_count: r.get(5)?,
                trash_volume_count: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;

    Ok(rows)
}

#[tauri::command]
fn create_location(state: State<AppState>, name: String, description: String) -> Result<i64, String> {
    let _session = management(&state)?;
    if name.trim().is_empty() { return Err("Il nome è obbligatorio.".into()); }
    let mut conn = db(&state)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    if tx.query_row("SELECT id FROM locations WHERE name=?1 COLLATE NOCASE", [name.trim()], |r| r.get::<_, i64>(0)).optional().map_err(|e| e.to_string())?.is_some() {
        return Err("Esiste già una collocazione con questo nome.".into());
    }
    let id = get_or_create_location(&tx, &name)?;
    tx.execute("UPDATE locations SET description=?1 WHERE id=?2", params![text_or_none(&description), id]).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
fn update_location(state: State<AppState>, id: i64, name: String, description: String, sort_order: i64) -> Result<(), String> {
    let _session = management(&state)?;
    if name.trim().is_empty() { return Err("Il nome è obbligatorio.".into()); }
    let mut conn = db(&state)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let changed = tx.execute("UPDATE locations SET name=?1,description=?2,sort_order=?3 WHERE id=?4", params![name.trim(), text_or_none(&description), sort_order,id]).map_err(|e| if e.to_string().contains("UNIQUE") { "Esiste già una collocazione con questo nome.".into() } else { e.to_string() })?;
    if changed == 0 { return Err("Collocazione non trovata.".into()); }
    log_activity(&tx, "location_update", &format!("Modificata collocazione \"{}\"", name.trim()))?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_location(state: State<AppState>, id: i64, move_to: Option<i64>) -> Result<(), String> {
    let _session = management(&state)?;
    let mut conn = db(&state)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let name: String = tx.query_row("SELECT name FROM locations WHERE id=?1", [id], |r| r.get(0)).map_err(|e| e.to_string())?;
    let count: i64 = tx.query_row("SELECT COUNT(*) FROM book_locations WHERE location_id=?1", params![id], |r| r.get(0)).map_err(|e| e.to_string())?;
    if count > 0 {
        let target = move_to.ok_or("La collocazione contiene libri: scegli dove spostarli.")?;
        if target == id { return Err("Scegli una collocazione diversa.".into()); }
        let target_exists: i64 = tx.query_row("SELECT COUNT(*) FROM locations WHERE id=?1", params![target], |r| r.get(0)).map_err(|e| e.to_string())?;
        if target_exists == 0 { return Err("Collocazione di destinazione non trovata.".into()); }
        let mut stmt = tx.prepare("SELECT book_id,quantity FROM book_locations WHERE location_id=?1").map_err(|e| e.to_string())?;
        let rows = stmt.query_map(params![id], |r| Ok((r.get::<_,i64>(0)?, r.get::<_,i64>(1)?))).map_err(|e| e.to_string())?.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
        drop(stmt);
        for (book_id,qty) in rows {
            tx.execute("INSERT INTO book_locations(book_id,location_id,quantity) VALUES(?1,?2,?3) ON CONFLICT(book_id,location_id) DO UPDATE SET quantity=quantity+excluded.quantity", params![book_id,target,qty]).map_err(|e| e.to_string())?;
        }
        tx.execute("DELETE FROM book_locations WHERE location_id=?1", params![id]).map_err(|e| e.to_string())?;
    }
    tx.execute("DELETE FROM locations WHERE id=?1", params![id]).map_err(|e| e.to_string())?;
    log_activity(&tx, "location_delete", &format!("Eliminata collocazione \"{name}\"; conservati i volumi anche nel Cestino"))?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

fn get_or_create_location(tx: &rusqlite::Transaction<'_>, name: &str) -> Result<i64, String> {
    let clean = name.trim();
    if clean.is_empty() { return Err("Scegli una collocazione per ogni riga da importare.".into()); }
    if let Some(id) = tx.query_row("SELECT id FROM locations WHERE name=?1 COLLATE NOCASE", params![clean], |r| r.get::<_,i64>(0)).optional().map_err(|e| e.to_string())? { return Ok(id); }
    let order: i64 = tx.query_row("SELECT COALESCE(MAX(sort_order),0)+1 FROM locations", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO locations(name,sort_order) VALUES(?1,?2)", params![clean,order]).map_err(|e| e.to_string())?;
    let id = tx.last_insert_rowid();
    log_activity(tx, "location_create", &format!("Creata collocazione \"{clean}\""))?;
    Ok(id)
}

#[tauri::command]
fn import_books(state: State<AppState>, rows: Vec<ImportRow>, destination: ImportDestination) -> Result<i64, String> {
    let _session = management(&state)?;
    let mut conn = db(&state)?;
    import_into_database(&mut conn, rows, destination)
}

fn import_into_database(conn: &mut Connection, rows: Vec<ImportRow>, destination: ImportDestination) -> Result<i64, String> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|e| e.to_string())?;
    let baseline = query_books(&tx, None, None, None, None, None)?;
    let mut session: BTreeMap<String, Vec<(i64, i64)>> = BTreeMap::new();
    let mut seen_keys = std::collections::BTreeSet::new();
    let mut imported = 0i64;
    for row in rows {
        if !seen_keys.insert(row.key) { return Err("Riga di importazione ripetuta.".into()); }
        if row.action == ImportAction::Skip { continue; }
        let title = row.title.trim();
        if title.is_empty() { return Err("Il titolo è obbligatorio per ogni riga da importare.".into()); }
        if row.quantity < 1 { return Err("La quantità deve essere almeno 1.".into()); }
        let location = match destination.mode {
            ImportMode::Manual => &destination.location_name,
            ImportMode::Csv => &row.location_name,
        };
        if location.trim().is_empty() { return Err("Scegli una collocazione per ogni riga da importare.".into()); }
        let isbn = normalize_isbn(row.isbn.as_deref().unwrap_or(""));
        let mut existing: Vec<i64> = baseline.iter().filter(|book| isbn.is_some() && normalize_isbn(book.isbn.as_deref().unwrap_or("")) == isbn).map(|book| book.id).collect();
        let mut confirmed = row.duplicate_ids;
        existing.sort_unstable(); confirmed.sort_unstable();
        if existing != confirmed { return Err("Il catalogo è cambiato: ricarica il CSV e verifica i duplicati prima di importare.".into()); }
        let previous = isbn.as_ref().and_then(|code| session.get(code)).cloned().unwrap_or_default();
        let expected_keys: Vec<i64> = previous.iter().map(|(key, _)| *key).collect();
        if expected_keys != row.duplicate_row_keys { return Err("I duplicati nella sessione sono cambiati: verifica nuovamente l'anteprima.".into()); }
        let book_id = match row.action {
            ImportAction::Copy => {
                if !existing.is_empty() {
                    row.copy_book_id.filter(|id| existing.contains(id)).ok_or("Scegli il libro esistente a cui aggiungere la copia.")?
                } else {
                    previous.iter().find(|(key, _)| Some(*key) == row.copy_row_key).map(|(_, id)| *id)
                        .ok_or("Scegli una riga precedente con lo stesso ISBN a cui aggiungere la copia.")?
                }
            },
            ImportAction::New => {
                tx.execute("INSERT INTO books(title,author,publisher,year,genre,isbn,notes) VALUES(?1,?2,?3,?4,?5,?6,?7)", params![title, row.author.as_deref().and_then(text_or_none), row.publisher.as_deref().and_then(text_or_none), row.year, row.genre.as_deref().filter(|value| text_or_none(value).is_some()), isbn, row.notes.as_deref().and_then(text_or_none)]).map_err(|e| e.to_string())?;
                let id = tx.last_insert_rowid();
                if let Some(code) = isbn { session.entry(code).or_default().push((row.key, id)); }
                id
            },
            ImportAction::Skip => unreachable!(),
        };
        let loc_id = get_or_create_location(&tx, location)?;
        tx.execute("INSERT INTO book_locations(book_id,location_id,quantity) VALUES(?1,?2,?3) ON CONFLICT(book_id,location_id) DO UPDATE SET quantity=quantity+excluded.quantity", params![book_id,loc_id,row.quantity]).map_err(|e| e.to_string())?;
        if row.action == ImportAction::Copy {
            tx.execute("UPDATE books SET updated_at=datetime('now','localtime') WHERE id=?1", params![book_id]).map_err(|e| e.to_string())?;
        }
        imported += 1;
    }
    log_activity(&tx, "import", &format!("Import completato: {imported} righe"))?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(imported)
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> { fs::read_to_string(path).map_err(|e| e.to_string()) }
#[tauri::command]
fn write_text_file(state: State<AppState>, path: String, contents: String) -> Result<(), String> {
    check_export_destination(&state, Path::new(&path))?;
    fs::write(path, contents).map_err(|e| e.to_string())
}
#[tauri::command]
fn write_binary_file(state: State<AppState>, path: String, bytes: Vec<u8>) -> Result<(), String> {
    check_export_destination(&state, Path::new(&path))?;
    fs::write(path, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn backup_database(state: State<AppState>, destination: String) -> Result<(), String> {
    let _session = state.session.lock().map_err(|_| "Sessione non disponibile.")?;
    check_export_destination(&state, Path::new(&destination))?;
    let conn = db(&state)?;
    snapshot(&conn, Path::new(&destination))
}

#[tauri::command]
fn restore_database(state: State<AppState>, source: String) -> Result<(), String> {
    let _session = management(&state)?;
    restore_catalog(&state, Path::new(&source))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    run_context(tauri::generate_context!());
}

// This entry point is compiled only into the isolated native verification example.
#[cfg(feature = "release-verification")]
pub fn run_release_verification() {
    let mut context = tauri::generate_context!();
    let suffix = std::env::var("CATALOGO_RELEASE_TEST_ID").expect("Missing temporary test identifier");
    assert!(!suffix.is_empty() && suffix.bytes().all(|value| value.is_ascii_digit()));
    context.config_mut().identifier = format!("dev.diaboliko.shelfdesk.release-test-{suffix}");
    run_context(context);
}

fn run_context(context: tauri::Context<tauri::Wry>) {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let db_path = data_dir.join("catalogo-biblioteca.db");
            init_database(&db_path).map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            let mut state = AppState::new(db_path).map_err(std::io::Error::other)?;
            state.backup_error = automatic_backup(&state, chrono::Local::now().date_naive()).err();
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_stats,list_books,recent_books,get_book,create_book,update_book,delete_books,move_books,merge_books,
            list_locations,list_genres,create_location,update_location,delete_location,import_books,
            read_text_file,write_text_file,write_binary_file,
            backup_database,restore_database,session_status,create_management_pin,unlock_management,lock_management,touch_management,change_management_pin,
            list_trash,restore_trash,purge_trash,empty_trash,recent_activity,backup_status
        ])
        .run(context)
        .expect("errore durante l'avvio dell'applicazione");
}

#[cfg(test)]
mod tests;
