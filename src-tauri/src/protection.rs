use super::*;
use rusqlite::{backup::Backup, OpenFlags};
use std::time::Duration;

pub(crate) fn log_activity(conn: &Connection, action: &str, description: &str) -> Result<(), String> {
    conn.execute("INSERT INTO activity_log(action,description) VALUES(?1,?2)", params![action, description]).map(|_| ()).map_err(|e| e.to_string())
}

#[derive(Debug, Serialize)]
pub(crate) struct Activity { id: i64, timestamp: String, action: String, description: String }

#[tauri::command]
pub(crate) fn recent_activity(state: State<AppState>) -> Result<Vec<Activity>, String> {
    let conn = db(&state)?;
    let mut stmt = conn.prepare("SELECT id,timestamp,action,description FROM activity_log ORDER BY id DESC LIMIT 12").map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(Activity { id: r.get(0)?, timestamp: r.get(1)?, action: r.get(2)?, description: r.get(3)? }))
        .map_err(|e| e.to_string())?.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
    Ok(rows)
}

#[derive(Debug, Serialize)]
pub(crate) struct TrashRow {
    id: i64, title: String, author: Option<String>, isbn: Option<String>, deleted_at: String,
    location_names: String, total_quantity: i64,
}

#[tauri::command]
pub(crate) fn list_trash(state: State<AppState>) -> Result<Vec<TrashRow>, String> {
    let conn = db(&state)?;
    let mut stmt = conn.prepare("SELECT b.id,b.title,b.author,b.isbn,b.deleted_at,
        COALESCE(group_concat(l.name || ' (' || bl.quantity || ')', ' · '),''), COALESCE(SUM(bl.quantity),0)
        FROM books b LEFT JOIN book_locations bl ON bl.book_id=b.id LEFT JOIN locations l ON l.id=bl.location_id
        WHERE b.deleted_at IS NOT NULL GROUP BY b.id ORDER BY b.deleted_at DESC,b.id DESC").map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(TrashRow { id: r.get(0)?, title: r.get(1)?, author: r.get(2)?, isbn: r.get(3)?,
        deleted_at: r.get(4)?, location_names: r.get(5)?, total_quantity: r.get(6)? }))
        .map_err(|e| e.to_string())?.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
    Ok(rows)
}

#[tauri::command]
pub(crate) fn restore_trash(state: State<AppState>, ids: Vec<i64>) -> Result<(), String> {
    let _session = management(&state)?;
    let mut conn = db(&state)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|e| e.to_string())?;
    for id in ids {
        let title: String = tx.query_row("SELECT title FROM books WHERE id=?1 AND deleted_at IS NOT NULL", [id], |r| r.get(0)).map_err(|_| "Libro non presente nel Cestino.")?;
        tx.execute("UPDATE books SET deleted_at=NULL,updated_at=datetime('now','localtime') WHERE id=?1", [id]).map_err(|e| e.to_string())?;
        log_activity(&tx, "book_restore", &format!("Ripristinato dal Cestino \"{title}\""))?;
    }
    tx.commit().map_err(|e| e.to_string())
}

fn purge(conn: &mut Connection, ids: Vec<i64>) -> Result<(), String> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|e| e.to_string())?;
    for id in ids {
        let title: String = tx.query_row("SELECT title FROM books WHERE id=?1 AND deleted_at IS NOT NULL", [id], |r| r.get(0)).map_err(|_| "Libro non presente nel Cestino.")?;
        tx.execute("DELETE FROM books WHERE id=?1 AND deleted_at IS NOT NULL", [id]).map_err(|e| e.to_string())?;
        log_activity(&tx, "book_purge", &format!("Eliminato definitivamente \"{title}\""))?;
    }
    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn purge_trash(state: State<AppState>, ids: Vec<i64>, confirmed: bool) -> Result<(), String> {
    let _session = management(&state)?;
    if !confirmed { return Err("Conferma esplicitamente l'eliminazione definitiva.".into()); }
    purge(&mut db(&state)?, ids)
}

#[tauri::command]
pub(crate) fn empty_trash(state: State<AppState>, confirmation: String) -> Result<(), String> {
    let _session = management(&state)?;
    if confirmation != "SVUOTA" { return Err("Scrivi SVUOTA per confermare.".into()); }
    let ids = list_trash(state.clone())?.iter().map(|row| row.id).collect();
    let mut conn = db(&state)?;
    safety_backup(&state, &conn, "prima-svuota-cestino")?;
    purge(&mut conn, ids)
}

// Export commands remain available in consultation, but cannot overwrite application data.
pub(crate) fn check_export_destination(state: &AppState, path: &Path) -> Result<(), String> {
    let data = fs::canonicalize(state.db_path.parent().ok_or("Directory dati non valida.")?).map_err(|e| e.to_string())?;
    let resolved = if path.exists() { fs::canonicalize(path) } else {
        fs::canonicalize(path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new(".")))
            .map(|parent| parent.join(path.file_name().unwrap_or_default()))
    }.map_err(|e| e.to_string())?;
    if resolved.to_string_lossy().to_lowercase().starts_with(&(data.to_string_lossy().to_lowercase() + std::path::MAIN_SEPARATOR_STR)) || resolved == data {
        return Err("Salva esportazioni e backup manuali fuori dalla directory dati dell'applicazione.".into());
    }
    Ok(())
}

pub(crate) fn snapshot(conn: &Connection, path: &Path) -> Result<(), String> {
    let mut destination = Connection::open(path).map_err(|e| e.to_string())?;
    destination.busy_timeout(Duration::from_secs(5)).map_err(|e| e.to_string())?;
    Backup::new(conn, &mut destination).and_then(|backup| backup.run_to_completion(256, Duration::from_millis(10), None)).map_err(|e| e.to_string())
}

fn backup_dir(state: &AppState) -> Result<PathBuf, String> {
    let directory = state.db_path.parent().ok_or("Directory dati non valida.")?.join("backups");
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    Ok(directory)
}

// An indexer or antivirus can briefly keep a new snapshot open on Windows.
// Retry only sharing/lock violations. Surface all other I/O failures immediately.
fn backup_file_op(mut operation: impl FnMut() -> std::io::Result<()>) -> Result<(), String> {
    for attempt in 0..=5 {
        match operation() {
            Ok(()) => return Ok(()),
            Err(error) if cfg!(windows) && matches!(error.raw_os_error(), Some(32 | 33)) && attempt < 5 => {
                std::thread::sleep(Duration::from_millis(40 << attempt));
            }
            Err(error) => return Err(error.to_string()),
        }
    }
    unreachable!()
}

pub(crate) fn automatic_backup(state: &AppState, day: chrono::NaiveDate) -> Result<(), String> {
    let directory = backup_dir(state)?;
    let destination = directory.join(format!("catalogo-auto-{day}.db"));
    if !destination.exists() {
        let pending = directory.join(format!("catalogo-auto-{day}.pending"));
        let conn = Connection::open(&state.db_path).map_err(|e| e.to_string())?;
        snapshot(&conn, &pending)?;
        backup_file_op(|| fs::rename(&pending, &destination))?;
    }
    let mut files = fs::read_dir(&directory).map_err(|e| e.to_string())?
        .filter_map(Result::ok).filter(|entry| entry.file_type().map(|kind| kind.is_file()).unwrap_or(false))
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let date = name.strip_prefix("catalogo-auto-")?.strip_suffix(".db")?;
            if date.len() != 10 || chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_err() { return None; }
            Some(entry.path())
        }).collect::<Vec<_>>();
    files.sort();
    let obsolete = files.len().saturating_sub(30);
    for path in files.into_iter().take(obsolete) {
        if path.parent() != Some(directory.as_path()) { return Err("Percorso backup non valido.".into()); }
        backup_file_op(|| fs::remove_file(&path))?;
    }
    Ok(())
}

pub(crate) fn safety_backup(state: &AppState, conn: &Connection, reason: &str) -> Result<PathBuf, String> {
    let destination = backup_dir(state)?.join(format!("catalogo-sicurezza-{}-{reason}.db", chrono::Local::now().format("%Y-%m-%d_%H-%M-%S-%f")));
    snapshot(conn, &destination)?;
    Ok(destination)
}

pub(crate) fn restore_catalog(state: &AppState, source: &Path) -> Result<(), String> {
    let check = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| "Il file selezionato non è un database SQLite valido.")?;
    let integrity: String = check.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    if integrity != "ok" { return Err(format!("Backup non integro: {integrity}")); }
    // Validate and migrate an isolated snapshot before touching the current catalog.
    for table in ["books", "locations", "book_locations", "settings"] {
        check.prepare(&format!("SELECT * FROM {table} LIMIT 0")).map_err(|_| "Il database non appartiene a questa applicazione.")?;
    }
    let staged_path = backup_dir(state)?.join(format!("ripristino-{}.pending", chrono::Local::now().timestamp_nanos_opt().unwrap_or_default()));
    snapshot(&check, &staged_path)?;
    let result = (|| {
        init_database(&staged_path)?;
        let staged = Connection::open(&staged_path).map_err(|e| e.to_string())?;
        query_books(&staged, None, None, None, None, None)?;
        staged.prepare("SELECT id,name,description,sort_order FROM locations LIMIT 0").map_err(|e| e.to_string())?;
        let fk_errors: i64 = staged.query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| r.get(0)).map_err(|e| e.to_string())?;
        if fk_errors != 0 { return Err("Il backup contiene riferimenti a libri o collocazioni mancanti.".into()); }
        log_activity(&staged, "backup_restore", "Ripristinato backup del catalogo")?;
        let mut current = Connection::open(&state.db_path).map_err(|e| e.to_string())?;
        current.busy_timeout(Duration::from_secs(5)).map_err(|e| e.to_string())?;
        safety_backup(state, &current, "prima-ripristino")?;
        Backup::new(&staged, &mut current).and_then(|backup| backup.run_to_completion(256, Duration::from_millis(10), None)).map_err(|e| e.to_string())
    })();
    // Only remove the exact temporary file created in the app backup directory.
    if staged_path.parent() == Some(backup_dir(state)?.as_path()) { let _ = fs::remove_file(staged_path); }
    result
}

#[derive(Serialize)]
pub(crate) struct BackupStatus { directory: String, error: Option<String> }
#[tauri::command]
pub(crate) fn backup_status(state: State<AppState>) -> Result<BackupStatus, String> {
    Ok(BackupStatus { directory: backup_dir(&state)?.to_string_lossy().into_owned(), error: state.backup_error.clone() })
}
