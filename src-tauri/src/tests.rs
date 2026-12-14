use super::*;
use tauri::test::{mock_app, MockRuntime};

// Tauri normally links its Windows manifest only into the application binary.
// The native test harness also needs Common Controls v6 for the dialog library.
#[cfg(target_env = "msvc")]
#[link(name = "resource", kind = "dylib")]
unsafe extern "C" {}

struct TestDb {
    app: tauri::App<MockRuntime>,
    directory: PathBuf,
}

impl TestDb {
    fn new() -> Self {
        let test = Self::locked();
        create_management_pin(test.state(), "123456".into(), "123456".into()).unwrap();
        test
    }
    fn locked() -> Self {
        let suffix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let directory = std::env::temp_dir().join(format!("catalogo-v1-test-{}-{suffix}", std::process::id()));
        let db_path = directory.join("data").join("catalogo.db");
        init_database(&db_path).unwrap();
        let app = mock_app();
        app.manage(AppState::new(db_path).unwrap());
        Self { app, directory }
    }
    fn state(&self) -> State<'_, AppState> { self.app.state() }
}

impl Drop for TestDb {
    fn drop(&mut self) {
        let temporary = std::env::temp_dir();
        assert!(self.directory.is_absolute() && self.directory.starts_with(&temporary));
        assert!(self.directory.file_name().unwrap().to_string_lossy().starts_with("catalogo-v1-test-"));
        fs::remove_dir_all(&self.directory).unwrap();
    }
}

fn book(location_id: i64) -> BookInput {
    BookInput { title: "Titolo di prova".into(), author: "Autore".into(), publisher: "Editore".into(),
        year: Some(2020), genre: "Religione / Spiritualità".into(), isbn: "9781234567897".into(), notes: "Note".into(),
        placements: vec![PlacementInput { location_id, quantity: 2 }] }
}

fn row(key: i64, title: &str, isbn: &str, location: &str) -> ImportRow {
    ImportRow { key, action: ImportAction::New, duplicate_ids: vec![], duplicate_row_keys: vec![],
        copy_book_id: None, copy_row_key: None, number: None, title: title.into(), author: Some("Autore".into()),
        publisher: Some("Editore".into()), year: Some(2020), genre: Some("Religione / Liturgia".into()),
        isbn: Some(isbn.into()), location_name: location.into(), quantity: 2, notes: Some("Note".into()) }
}

fn csv_destination() -> ImportDestination { ImportDestination { mode: ImportMode::Csv, location_name: String::new() } }
fn all_books(test: &TestDb) -> Vec<BookRow> { list_books(test.state(), None, None, None, None).unwrap() }

#[test]
fn startup_locked_rejects_every_catalog_mutation_in_rust() {
    let test = TestDb::locked();
    let status = session_status(test.state()).unwrap();
    assert!(!status.configured && !status.unlocked);
    let merge = MergeInput { first_id: 1, second_id: 2, expected: vec![], choices: MergeChoices {
        title: 1, author: 1, publisher: 1, year: 1, genre: 1, isbn: 1, notes: 1 } };
    let errors = vec![
        create_book(test.state(), book(1)).unwrap_err(),
        update_book(test.state(), 1, book(1)).unwrap_err(),
        delete_books(test.state(), vec![1]).unwrap_err(),
        move_books(test.state(), vec![1], 2).unwrap_err(),
        merge_books(test.state(), merge).unwrap_err(),
        create_location(test.state(), "A".into(), String::new()).unwrap_err(),
        update_location(test.state(), 1, "A".into(), String::new(), 1).unwrap_err(),
        delete_location(test.state(), 1, None).unwrap_err(),
        import_books(test.state(), vec![], csv_destination()).unwrap_err(),
        restore_database(test.state(), "non-esiste.db".into()).unwrap_err(),
        restore_trash(test.state(), vec![1]).unwrap_err(),
        purge_trash(test.state(), vec![1], true).unwrap_err(),
        empty_trash(test.state(), "SVUOTA".into()).unwrap_err(),
        change_management_pin(test.state(), "1234".into(), "5678".into(), "5678".into()).unwrap_err(),
    ];
    assert!(errors.iter().all(|error| error == LOCKED), "{errors:?}");
    assert!(all_books(&test).is_empty());
    assert!(recent_activity(test.state()).unwrap().is_empty());
    assert!(list_trash(test.state()).unwrap().is_empty());
    let manual = test.directory.join("manuale.db");
    backup_database(test.state(), manual.to_string_lossy().into_owned()).unwrap();
    write_text_file(test.state(), test.directory.join("export.csv").to_string_lossy().into_owned(), "Titolo".into()).unwrap();
    assert!(write_text_file(test.state(), test.state().db_path.to_string_lossy().into_owned(), "overwrite".into()).is_err());
    assert!(write_binary_file(test.state(), test.state().security_path().to_string_lossy().into_owned(), vec![0]).is_err());
    assert!(backup_database(test.state(), test.state().db_path.to_string_lossy().into_owned()).is_err());
    assert!(backup_database(test.state(), test.state().security_path().to_string_lossy().into_owned()).is_err());
}

#[test]
fn pin_validation_hash_persistence_unlock_change_manual_lock_and_restart() {
    let test = TestDb::locked();
    for (pin, confirmation) in [("123", "123"), ("123456789", "123456789"), ("abcd", "abcd"), ("1234", "4321")] {
        assert!(create_management_pin(test.state(), pin.into(), confirmation.into()).is_err());
    }
    assert!(!test.state().security_path().exists());
    assert!(create_management_pin(test.state(), "123456".into(), "123456".into()).unwrap().unlocked);
    let original = fs::read_to_string(test.state().security_path()).unwrap();
    assert!(original.starts_with("$argon2id$"));
    assert!(!original.contains("123456"));
    assert!(create_management_pin(test.state(), "9876".into(), "9876".into()).is_err());
    assert!(!lock_management(test.state()).unwrap().unlocked);
    assert_eq!(unlock_management(test.state(), "000000".into()).unwrap_err(), "PIN non corretto.");
    assert!(!session_status(test.state()).unwrap().unlocked);
    assert!(unlock_management(test.state(), "123456".into()).unwrap().unlocked);
    assert!(change_management_pin(test.state(), "0000".into(), "9876".into(), "9876".into()).is_err());
    assert_eq!(fs::read_to_string(test.state().security_path()).unwrap(), original);
    change_management_pin(test.state(), "123456".into(), "9876".into(), "9876".into()).unwrap();
    assert_ne!(fs::read_to_string(test.state().security_path()).unwrap(), original);
    let restarted = mock_app(); restarted.manage(AppState::new(test.state().db_path.clone()).unwrap());
    let status = session_status(restarted.state()).unwrap();
    assert!(status.configured && !status.unlocked);
    assert!(unlock_management(restarted.state(), "123456".into()).is_err());
    assert!(unlock_management(restarted.state(), "9876".into()).unwrap().unlocked);
    security::expire(&test.state());
    assert!(!session_status(test.state()).unwrap().unlocked);
    assert_eq!(touch_management(test.state()).unwrap_err(), LOCKED);
    assert_eq!(create_location(test.state(), "Bloccata".into(), String::new()).unwrap_err(), LOCKED);
}

#[test]
fn repeated_wrong_pins_are_rate_limited_in_backend() {
    let test = TestDb::new();
    lock_management(test.state()).unwrap();
    for _ in 0..5 { assert_eq!(unlock_management(test.state(), "000000".into()).unwrap_err(), "PIN non corretto."); }
    assert!(session_status(test.state()).unwrap().retry_after_seconds > 0);
    assert!(unlock_management(test.state(), "123456".into()).unwrap_err().contains("Troppi tentativi"));
    assert!(!session_status(test.state()).unwrap().unlocked);
}

#[test]
fn trash_preserves_all_data_and_placements_and_is_excluded_from_every_catalog_query() {
    let test = TestDb::new();
    let a = create_location(test.state(), "A".into(), String::new()).unwrap();
    let b = create_location(test.state(), "B".into(), String::new()).unwrap();
    let mut input = book(a); input.placements.push(PlacementInput { location_id: b, quantity: 3 });
    let id = create_book(test.state(), input).unwrap();
    let before = get_book(test.state(), id).unwrap();
    delete_books(test.state(), vec![id]).unwrap();
    assert!(all_books(&test).is_empty());
    assert!(list_books(test.state(), Some("Titolo".into()), Some(a), None, Some("present".into())).unwrap().is_empty());
    assert!(recent_books(test.state(), 5).unwrap().is_empty());
    assert!(list_genres(test.state()).unwrap().is_empty());
    assert!(get_book(test.state(), id).is_err());
    assert_eq!((get_stats(test.state()).unwrap().titles, get_stats(test.state()).unwrap().volumes), (0, 0));
    let trash = serde_json::to_value(list_trash(test.state()).unwrap()).unwrap();
    assert_eq!(trash[0]["id"], id); assert_eq!(trash[0]["total_quantity"], 5);
    assert_eq!(list_locations(test.state()).unwrap()[0].trash_volume_count, 2);
    assert!(update_book(test.state(), id, book(a)).is_err());
    assert!(move_books(test.state(), vec![id], b).is_err());
    restore_trash(test.state(), vec![id]).unwrap();
    assert_eq!(get_book(test.state(), id).unwrap(), before);
    assert!(list_trash(test.state()).unwrap().is_empty());
    assert!(purge_trash(test.state(), vec![id], true).is_err());
    delete_books(test.state(), vec![id]).unwrap();
    assert!(purge_trash(test.state(), vec![id], false).is_err());
    purge_trash(test.state(), vec![id], true).unwrap();
    let conn = db(&test.state()).unwrap();
    assert_eq!(conn.query_row("SELECT COUNT(*) FROM book_locations", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
    assert!(list_trash(test.state()).unwrap().is_empty());
    assert_eq!(list_locations(test.state()).unwrap().len(), 2);
    let events = serde_json::to_value(recent_activity(test.state()).unwrap()).unwrap();
    for action in ["book_create", "book_trash", "book_restore", "book_purge"] {
        assert!(events.as_array().unwrap().iter().any(|event| event["action"] == action && event["timestamp"].as_str().unwrap().len() >= 19));
    }
}

#[test]
fn deleting_a_location_moves_trash_placements_without_losing_quantities() {
    let test = TestDb::new();
    let a = create_location(test.state(), "A".into(), String::new()).unwrap();
    let b = create_location(test.state(), "B".into(), String::new()).unwrap();
    let mut input = book(a); input.placements.push(PlacementInput { location_id: b, quantity: 3 });
    let id = create_book(test.state(), input).unwrap();
    delete_books(test.state(), vec![id]).unwrap();
    assert!(delete_location(test.state(), a, None).is_err());
    delete_location(test.state(), a, Some(b)).unwrap();
    restore_trash(test.state(), vec![id]).unwrap();
    let detail = get_book(test.state(), id).unwrap();
    assert_eq!(detail.row.total_quantity, 5);
    assert_eq!(detail.placements.len(), 1);
    assert_eq!(detail.placements[0].location_id, b);
}

#[test]
fn automatic_backups_once_a_day_and_retention_only_removes_automatic_files() {
    let test = TestDb::new();
    let state = test.state();
    let directory = state.db_path.parent().unwrap().join("backups");
    fs::create_dir_all(&directory).unwrap();
    fs::write(directory.join("manuale.db"), "manuale").unwrap();
    fs::write(directory.join("catalogo-sicurezza-prova.db"), "sicurezza").unwrap();
    fs::write(directory.join("catalogo-auto-non-data.db"), "non toccare").unwrap();
    let day = chrono::NaiveDate::from_ymd_opt(2026, 10, 10).unwrap();
    automatic_backup(&state, day).unwrap();
    let today = directory.join(format!("catalogo-auto-{day}.db"));
    let original = fs::read(&today).unwrap();
    create_location(test.state(), "Dopo il backup".into(), String::new()).unwrap();
    automatic_backup(&state, day).unwrap();
    assert_eq!(fs::read(&today).unwrap(), original);
    let backup = Connection::open(&today).unwrap();
    assert_eq!(backup.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0)).unwrap(), "ok");
    drop(backup);
    for offset in 1..35 { automatic_backup(&state, day + chrono::Duration::days(offset)).unwrap(); }
    let names = fs::read_dir(&directory).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect::<Vec<_>>();
    assert_eq!(names.iter().filter(|name| name.starts_with("catalogo-auto-2026-")).count(), 30);
    assert!(directory.join("manuale.db").exists() && directory.join("catalogo-sicurezza-prova.db").exists() && directory.join("catalogo-auto-non-data.db").exists());
    assert!(!today.exists());
}

#[test]
fn safety_backups_precede_restore_and_empty_trash_and_keep_pin_independent() {
    let test = TestDb::new();
    let location = create_location(test.state(), "Sala".into(), String::new()).unwrap();
    let id = create_book(test.state(), book(location)).unwrap();
    let manual = test.directory.join("manuale.db");
    backup_database(test.state(), manual.to_string_lossy().into_owned()).unwrap();
    delete_books(test.state(), vec![id]).unwrap();
    assert!(empty_trash(test.state(), "no".into()).is_err());
    assert!(!test.state().db_path.parent().unwrap().join("backups").exists());
    empty_trash(test.state(), "SVUOTA".into()).unwrap();
    assert!(list_trash(test.state()).unwrap().is_empty());
    let directory = test.state().db_path.parent().unwrap().join("backups");
    let before_purge = fs::read_dir(&directory).unwrap().map(|entry| entry.unwrap().path()).find(|path| path.to_string_lossy().contains("prima-svuota-cestino")).unwrap();
    let saved = Connection::open(before_purge).unwrap();
    assert_eq!(saved.query_row("SELECT COUNT(*) FROM books WHERE deleted_at IS NOT NULL", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    assert_eq!(saved.query_row("SELECT SUM(quantity) FROM book_locations", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
    drop(saved);
    change_management_pin(test.state(), "123456".into(), "87654321".into(), "87654321".into()).unwrap();
    let hash = fs::read_to_string(test.state().security_path()).unwrap();
    restore_database(test.state(), manual.to_string_lossy().into_owned()).unwrap();
    assert_eq!(all_books(&test).len(), 1);
    assert_eq!(fs::read_to_string(test.state().security_path()).unwrap(), hash);
    let before_restore = fs::read_dir(&directory).unwrap().map(|entry| entry.unwrap().path()).find(|path| path.to_string_lossy().contains("prima-ripristino")).unwrap();
    let previous = Connection::open(before_restore).unwrap();
    assert_eq!(previous.query_row("SELECT COUNT(*) FROM books", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
    assert_eq!(serde_json::to_value(recent_activity(test.state()).unwrap()).unwrap()[0]["action"], "backup_restore");
    lock_management(test.state()).unwrap();
    assert!(unlock_management(test.state(), "87654321".into()).unwrap().unlocked);
}

#[test]
fn safety_backup_failure_aborts_destructive_operations() {
    let test = TestDb::new();
    let location = create_location(test.state(), "Sala".into(), String::new()).unwrap();
    let id = create_book(test.state(), book(location)).unwrap();
    let manual = test.directory.join("manuale.db");
    backup_database(test.state(), manual.to_string_lossy().into_owned()).unwrap();
    delete_books(test.state(), vec![id]).unwrap();
    fs::write(test.state().db_path.parent().unwrap().join("backups"), "cartella non disponibile").unwrap();
    assert!(empty_trash(test.state(), "SVUOTA".into()).is_err());
    assert_eq!(list_trash(test.state()).unwrap().len(), 1);
    assert!(restore_database(test.state(), manual.to_string_lossy().into_owned()).is_err());
    assert_eq!(list_trash(test.state()).unwrap().len(), 1);
}

#[test]
fn existing_database_migration_is_idempotent_and_preserves_data() {
    let test = TestDb::locked();
    let path = test.directory.join("legacy.db");
    let conn = Connection::open(&path).unwrap();
    conn.execute_batch("CREATE TABLE books(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,author TEXT,publisher TEXT,year INTEGER,genre TEXT,isbn TEXT,notes TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
        CREATE TABLE locations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL COLLATE NOCASE UNIQUE,description TEXT,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
        CREATE TABLE book_locations(book_id INTEGER NOT NULL,location_id INTEGER NOT NULL,quantity INTEGER NOT NULL,PRIMARY KEY(book_id,location_id),FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE,FOREIGN KEY(location_id) REFERENCES locations(id) ON DELETE RESTRICT);
        CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
        INSERT INTO books(id,title,notes) VALUES(42,'Libro precedente','Da conservare');
        INSERT INTO locations(id,name) VALUES(12,'Collocazione precedente');
        INSERT INTO book_locations VALUES(42,12,7);
        INSERT INTO settings VALUES('valore_personale','conservato');").unwrap();
    let legacy_backup = test.directory.join("legacy-backup.db");
    snapshot(&conn, &legacy_backup).unwrap();
    drop(conn);
    init_database(&path).unwrap(); init_database(&path).unwrap();
    let migrated = Connection::open(&path).unwrap();
    let detail = load_book(&migrated, 42).unwrap();
    assert_eq!(detail.row.notes.as_deref(), Some("Da conservare"));
    assert_eq!(detail.row.total_quantity, 7); assert_eq!(detail.placements[0].location_id, 12);
    assert_eq!(migrated.query_row("SELECT value FROM settings WHERE key='valore_personale'", [], |r| r.get::<_, String>(0)).unwrap(), "conservato");
    assert_eq!(migrated.query_row("SELECT COUNT(*) FROM pragma_table_info('books') WHERE name='deleted_at'", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    create_management_pin(test.state(), "123456".into(), "123456".into()).unwrap();
    restore_database(test.state(), legacy_backup.to_string_lossy().into_owned()).unwrap();
    assert_eq!(get_book(test.state(), 42).unwrap().row.total_quantity, 7);
    assert_eq!(get_stats(test.state()).unwrap().titles, 1);
}

#[test]
fn history_covers_mutations_and_rolls_back_with_failed_operations() {
    let test = TestDb::new();
    let a = create_location(test.state(), "A".into(), String::new()).unwrap();
    let b = create_location(test.state(), "B".into(), String::new()).unwrap();
    update_location(test.state(), a, "Sala A".into(), String::new(), 1).unwrap();
    let first = create_book(test.state(), book(a)).unwrap();
    update_book(test.state(), first, book(a)).unwrap();
    move_books(test.state(), vec![first], b).unwrap();
    import_books(test.state(), vec![row(1, "Altro titolo", "", "Sala A")], csv_destination()).unwrap();
    let second = all_books(&test).into_iter().find(|row| row.id != first).unwrap().id;
    merge_books(test.state(), merge_input(&test, first, second)).unwrap();
    delete_location(test.state(), a, Some(b)).unwrap();
    let conn = db(&test.state()).unwrap();
    for action in ["book_create", "book_update", "book_move", "import", "book_merge", "location_create", "location_update", "location_delete"] {
        assert!(conn.query_row("SELECT COUNT(*) FROM activity_log WHERE action=?1 AND length(description)>0", [action], |r| r.get::<_, i64>(0)).unwrap() > 0, "{action}");
    }
    let before: i64 = conn.query_row("SELECT COUNT(*) FROM activity_log", [], |r| r.get(0)).unwrap();
    let count = all_books(&test).len();
    let mut invalid = book(b); invalid.placements[0].location_id = 999999;
    assert!(create_book(test.state(), invalid).is_err());
    assert_eq!(all_books(&test).len(), count);
    assert_eq!(conn.query_row("SELECT COUNT(*) FROM activity_log", [], |r| r.get::<_, i64>(0)).unwrap(), before);
}

#[test]
fn empty_database_and_manual_book_location_lifecycle() {
    let test = TestDb::new();
    let stats = get_stats(test.state()).unwrap();
    assert_eq!((stats.titles, stats.volumes, stats.locations), (0, 0, 0));
    assert!(all_books(&test).is_empty());
    assert!(list_genres(test.state()).unwrap().is_empty());
    let first = create_location(test.state(), "Sala A".into(), "Ingresso".into()).unwrap();
    let second = create_location(test.state(), "Sala B".into(), String::new()).unwrap();
    assert!(create_location(test.state(), "sala a".into(), String::new()).is_err());
    update_location(test.state(), first, "Sala lettura".into(), "Descrizione".into(), 2).unwrap();
    let id = create_book(test.state(), book(first)).unwrap();
    let mut updated = book(first);
    updated.title = "Libro modificato".into(); updated.genre = "Nuovo genere".into();
    updated.placements[0].quantity = 3;
    update_book(test.state(), id, updated).unwrap();
    let detail = get_book(test.state(), id).unwrap();
    assert_eq!(detail.row.title, "Libro modificato");
    assert_eq!(detail.row.publisher.as_deref(), Some("Editore"));
    assert_eq!(detail.row.total_quantity, 3);
    assert_eq!(list_books(test.state(), Some("modificato".into()), Some(first), None, Some("present".into())).unwrap().len(), 1);
    move_books(test.state(), vec![id], second).unwrap();
    assert_eq!(get_book(test.state(), id).unwrap().placements[0].location_id, second);
    delete_location(test.state(), second, Some(first)).unwrap();
    assert_eq!(get_book(test.state(), id).unwrap().row.total_quantity, 3);
    delete_books(test.state(), vec![id]).unwrap();
    purge_trash(test.state(), vec![id], true).unwrap();
    delete_location(test.state(), first, None).unwrap();
    assert!(all_books(&test).is_empty());
    assert!(list_locations(test.state()).unwrap().is_empty());
}

#[test]
fn import_destinations_and_whole_transaction_rollback() {
    let test = TestDb::new();
    let destination = ImportDestination { mode: ImportMode::Manual, location_name: "Scelta esplicita".into() };
    import_books(test.state(), vec![row(0, "A", "", "Libreria 1"), row(1, "B", "", "Ignorata")], destination).unwrap();
    let locations = list_locations(test.state()).unwrap();
    assert_eq!(locations.len(), 1); assert_eq!(locations[0].name, "Scelta esplicita");
    assert_eq!(locations[0].volume_count, 4);
    import_books(test.state(), vec![row(0, "C", "", "Dal CSV"), row(1, "D", "", "Scaffale di fallback")], csv_destination()).unwrap();
    let before = all_books(&test).len();
    assert!(import_books(test.state(), vec![row(0, "E", "", "Da annullare"), row(1, "", "", "Altra")], csv_destination()).is_err());
    assert_eq!(all_books(&test).len(), before);
    assert!(!list_locations(test.state()).unwrap().iter().any(|location| location.name == "Da annullare"));
    assert!(import_books(test.state(), vec![row(0, "Senza posizione", "", "")], csv_destination()).is_err());
    let mut invalid = row(0, "Quantità non valida", "", "Da annullare"); invalid.quantity = 0;
    assert!(import_books(test.state(), vec![invalid], csv_destination()).is_err());
    assert_eq!(all_books(&test).len(), before);
}

#[test]
fn isbn_duplicates_require_visible_decisions_and_allow_copy_or_new() {
    let test = TestDb::new();
    let location = create_location(test.state(), "Originale".into(), String::new()).unwrap();
    let id = create_book(test.state(), book(location)).unwrap();
    let conn = db(&test.state()).unwrap();
    conn.execute("UPDATE books SET isbn='978-1-2345-6789-7' WHERE id=?1", [id]).unwrap();
    let default_skip: ImportRow = serde_json::from_value(serde_json::json!({"key":0,"title":"Duplicato","isbn":"9781234567897","location_name":"Non creare","quantity":2})).unwrap();
    assert_eq!(import_books(test.state(), vec![default_skip], csv_destination()).unwrap(), 0);
    assert_eq!(list_locations(test.state()).unwrap().len(), 1);
    assert!(import_books(test.state(), vec![row(0, "Duplicato non confermato", "9781234567897", "Non creare")], csv_destination()).is_err());
    let mut copy = row(0, "Non sovrascrivere il titolo", "9781234567897", "Nuova sala");
    copy.action = ImportAction::Copy; copy.duplicate_ids = vec![id]; copy.copy_book_id = Some(id);
    import_books(test.state(), vec![copy], csv_destination()).unwrap();
    let detail = get_book(test.state(), id).unwrap();
    assert_eq!(detail.row.title, "Titolo di prova"); assert_eq!(detail.row.total_quantity, 4);
    assert_eq!(detail.placements.len(), 2);
    let mut new = row(0, "Record distinto", "9781234567897", "Nuova sala"); new.duplicate_ids = vec![id];
    import_books(test.state(), vec![new], csv_destination()).unwrap();
    assert_eq!(all_books(&test).len(), 2);
    let mut stale = row(0, "Catalogo cambiato", "9781234567897", "Non creare"); stale.duplicate_ids = vec![id];
    assert!(import_books(test.state(), vec![stale], csv_destination()).is_err());
    assert_eq!(all_books(&test).len(), 2);
}

#[test]
fn duplicate_isbn_inside_session_is_explicit_and_atomic() {
    let test = TestDb::new();
    let first = row(0, "Primo", "9781234567897", "Sala");
    let mut copy = row(1, "Copia", "9781234567897", "Seconda sala");
    copy.action = ImportAction::Copy; copy.copy_row_key = Some(0); copy.duplicate_row_keys = vec![0];
    let mut distinct = row(2, "Record nuovo", "9781234567897", "Sala"); distinct.duplicate_row_keys = vec![0];
    import_books(test.state(), vec![first, copy, distinct], csv_destination()).unwrap();
    let books = all_books(&test);
    assert_eq!(books.len(), 2);
    assert_eq!(books.iter().find(|book| book.title == "Primo").unwrap().total_quantity, 4);
    let other = TestDb::new();
    assert!(import_books(other.state(), vec![row(0, "Primo", "9781234567897", "Sala"), row(1, "Non confermato", "9781234567897", "Sala")], csv_destination()).is_err());
    assert!(all_books(&other).is_empty());
    assert!(list_locations(other.state()).unwrap().is_empty());
}

#[test]
fn genres_are_global_normalized_and_hierarchical_without_changing_records() {
    let test = TestDb::new();
    let conn = db(&test.state()).unwrap();
    for (title, genre) in [("A", " Religione/Spiritualità "), ("B", "religione / spiritualità"), ("C", "RELIGIONE/ Liturgia"), ("D", "Religione"), ("E", "Religione antica / Studi"), ("F", "Esegesi / Nuovo Testamento")] {
        conn.execute("INSERT INTO books(title,genre) VALUES(?1,?2)", params![title, genre]).unwrap();
    }
    assert_eq!(list_genres(test.state()).unwrap().len(), 5);
    assert_eq!(list_books(test.state(), None, None, Some(" religione ".into()), None).unwrap().len(), 4);
    assert_eq!(list_books(test.state(), None, None, Some("RELIGIONE/ spiritualità".into()), None).unwrap().len(), 2);
    assert_eq!(list_books(test.state(), Some("F".into()), None, None, None).unwrap().len(), 1);
    assert_eq!(list_genres(test.state()).unwrap().len(), 5);
    let raw: String = conn.query_row("SELECT genre FROM books WHERE title='A'", [], |row| row.get(0)).unwrap();
    assert_eq!(raw, " Religione/Spiritualità ");
}

#[test]
fn backup_restore_round_trip_with_open_wal_connection() {
    let test = TestDb::new();
    let location = create_location(test.state(), "Sala".into(), String::new()).unwrap();
    let first = create_book(test.state(), book(location)).unwrap();
    // An open connection keeps WAL active, as can happen during a UI refresh.
    let conn = db(&test.state()).unwrap();
    let destination = test.directory.join("backup.db").to_string_lossy().into_owned();
    backup_database(test.state(), destination.clone()).unwrap();
    let mut later = book(location); later.title = "Dopo il backup".into(); later.isbn.clear();
    create_book(test.state(), later).unwrap();
    assert_eq!(all_books(&test).len(), 2);
    restore_database(test.state(), destination).unwrap();
    assert_eq!(all_books(&test).len(), 1);
    assert_eq!(get_book(test.state(), first).unwrap().row.total_quantity, 2);
    let broken = test.directory.join("invalid.db"); fs::write(&broken, "non sqlite").unwrap();
    assert!(restore_database(test.state(), broken.to_string_lossy().into_owned()).is_err());
    assert_eq!(all_books(&test).len(), 1);
    drop(conn);
}

fn merge_input(test: &TestDb, first_id: i64, second_id: i64) -> MergeInput {
    MergeInput {
        first_id, second_id,
        choices: MergeChoices { title: second_id, author: first_id, publisher: second_id, year: second_id,
            genre: second_id, isbn: second_id, notes: first_id },
        expected: vec![get_book(test.state(), first_id).unwrap(), get_book(test.state(), second_id).unwrap()],
    }
}

#[test]
fn merge_keeps_chosen_fields_and_sums_shared_and_distinct_locations() {
    let test = TestDb::new();
    let a = create_location(test.state(), "Sala A".into(), String::new()).unwrap();
    let b = create_location(test.state(), "Sala B".into(), String::new()).unwrap();
    let c = create_location(test.state(), "Sala C".into(), String::new()).unwrap();
    let mut first = book(a);
    first.title = "Atlante biblico".into(); first.author = "Giacomo Perego".into();
    first.isbn.clear(); first.year = None; first.notes = "Note A".into();
    first.placements = vec![PlacementInput { location_id: a, quantity: 1 }, PlacementInput { location_id: b, quantity: 2 }];
    let first_id = create_book(test.state(), first).unwrap();
    let mut second = book(a);
    second.title = "Atlante biblico interdisciplinare".into(); second.author = "Perego, Giacomo".into();
    second.publisher = "San Paolo".into(); second.year = Some(2007); second.isbn = "9788821538278".into();
    second.placements = vec![PlacementInput { location_id: a, quantity: 3 }, PlacementInput { location_id: c, quantity: 4 }];
    let second_id = create_book(test.state(), second).unwrap();
    let conn = db(&test.state()).unwrap();
    conn.execute("UPDATE books SET genre=' Patristica/ Teologia ' WHERE id=?1", [second_id]).unwrap();
    assert_eq!(merge_books(test.state(), merge_input(&test, first_id, second_id)).unwrap(), first_id);
    let merged = get_book(test.state(), first_id).unwrap();
    assert_eq!(all_books(&test).len(), 1);
    assert_eq!(merged.row.title, "Atlante biblico interdisciplinare");
    assert_eq!(merged.row.author.as_deref(), Some("Giacomo Perego"));
    assert_eq!(merged.row.publisher.as_deref(), Some("San Paolo"));
    assert_eq!(merged.row.year, Some(2007));
    assert_eq!(merged.row.isbn.as_deref(), Some("9788821538278"));
    assert_eq!(merged.row.genre.as_deref(), Some(" Patristica/ Teologia "));
    assert_eq!(merged.row.notes.as_deref(), Some("Note A"));
    assert_eq!(merged.row.total_quantity, 10);
    assert_eq!(merged.placements.iter().map(|placement| (placement.location_id, placement.quantity)).collect::<Vec<_>>(), vec![(a, 4), (b, 2), (c, 4)]);
    assert!(get_book(test.state(), second_id).is_err());
    assert_eq!(get_stats(test.state()).unwrap().volumes, 10);
}

#[test]
fn merge_rejects_stale_or_invalid_choices_and_rolls_back_sql_failure() {
    let test = TestDb::new();
    let location = create_location(test.state(), "Sala".into(), String::new()).unwrap();
    let first = create_book(test.state(), book(location)).unwrap();
    let mut second_input = book(location); second_input.title = "Altro titolo".into();
    let second = create_book(test.state(), second_input).unwrap();
    let before = get_book(test.state(), first).unwrap();
    let mut invalid = merge_input(&test, first, second); invalid.choices.genre = 99999;
    assert!(merge_books(test.state(), invalid).is_err());
    let stale = merge_input(&test, first, second);
    let conn = db(&test.state()).unwrap();
    conn.execute("UPDATE books SET notes='Modificato dopo il confronto' WHERE id=?1", [second]).unwrap();
    assert!(merge_books(test.state(), stale).is_err());
    assert_eq!(get_book(test.state(), first).unwrap(), before);
    conn.execute_batch("CREATE TRIGGER fail_merge BEFORE DELETE ON books BEGIN SELECT RAISE(ABORT,'errore simulato'); END;").unwrap();
    assert!(merge_books(test.state(), merge_input(&test, first, second)).is_err());
    assert_eq!(get_book(test.state(), first).unwrap(), before);
    assert_eq!(all_books(&test).len(), 2);
    assert_eq!(get_stats(test.state()).unwrap().volumes, 4);
    conn.execute_batch("DROP TRIGGER fail_merge;").unwrap();
    assert!(merge_books(test.state(), merge_input(&test, first, first)).is_err());
}

#[test]
fn import_preserves_each_submitted_genre_after_preview_reordering_and_exclusion() {
    let test = TestDb::new();
    let mut third = row(30, "C", "", "Sala"); third.genre = Some(" Patristica/Teologia ".into());
    let mut first = row(10, "A", "", "Sala"); first.genre = Some("Religione / Spiritualità".into());
    // Preview keys are intentionally nonconsecutive: another row was excluded.
    import_books(test.state(), vec![third, first], csv_destination()).unwrap();
    let books = all_books(&test);
    assert_eq!(books.len(), 2);
    assert_eq!(books.iter().find(|book| book.title == "A").unwrap().genre.as_deref(), Some("Religione / Spiritualità"));
    assert_eq!(books.iter().find(|book| book.title == "C").unwrap().genre.as_deref(), Some(" Patristica/Teologia "));
}
