use super::*;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use rand_core::OsRng;
use std::{io::Write, sync::{MutexGuard, Mutex}, time::{Duration, Instant}};

pub(crate) const LOCKED: &str = "Per modificare il catalogo devi sbloccare la modalità Gestione.";
const IDLE: Duration = Duration::from_secs(15 * 60);

pub(crate) struct Session {
    hash: Option<String>,
    unlocked: bool,
    last_activity: Instant,
    failures: u32,
    blocked_until: Option<Instant>,
}

#[derive(Debug, Serialize)]
pub(crate) struct SessionStatus {
    pub(crate) configured: bool,
    pub(crate) unlocked: bool,
    pub(crate) retry_after_seconds: u64,
}

impl Session {
    pub(crate) fn load(path: &Path) -> Result<Mutex<Self>, String> {
        let hash = match fs::read_to_string(path) {
            Ok(value) => { PasswordHash::new(value.trim()).map_err(|_| "File di sicurezza non valido.")?; Some(value.trim().to_owned()) },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e.to_string()),
        };
        Ok(Mutex::new(Self { hash, unlocked: false, last_activity: Instant::now(), failures: 0, blocked_until: None }))
    }
    fn status(&mut self) -> SessionStatus {
        if self.last_activity.elapsed() >= IDLE { self.unlocked = false; }
        SessionStatus { configured: self.hash.is_some(), unlocked: self.unlocked,
            retry_after_seconds: self.blocked_until.map(|until| until.saturating_duration_since(Instant::now()).as_secs().saturating_add(1)).unwrap_or(0) }
    }
    fn verify(&mut self, pin: &str) -> Result<(), String> {
        if self.blocked_until.is_some_and(|until| until > Instant::now()) {
            return Err(format!("Troppi tentativi. Attendi {} secondi.", self.status().retry_after_seconds));
        }
        let hash = self.hash.as_deref().ok_or("Configura prima il PIN gestione.")?;
        let parsed = PasswordHash::new(hash).map_err(|_| "File di sicurezza non valido.")?;
        if Argon2::default().verify_password(pin.as_bytes(), &parsed).is_err() {
            self.failures = self.failures.saturating_add(1);
            if self.failures >= 5 { self.blocked_until = Some(Instant::now() + Duration::from_secs((self.failures as u64 - 4).saturating_mul(3).min(30))); }
            return Err("PIN non corretto.".into());
        }
        self.failures = 0; self.blocked_until = None;
        Ok(())
    }
}

pub(crate) fn management(state: &AppState) -> Result<MutexGuard<'_, Session>, String> {
    let mut session = state.session.lock().map_err(|_| "Sessione non disponibile.")?;
    if !session.status().unlocked { return Err(LOCKED.into()); }
    session.last_activity = Instant::now();
    // Hold this guard through the mutation: locking cannot race a write already authorized.
    Ok(session)
}

fn hash_pin(pin: &str, confirmation: &str) -> Result<String, String> {
    if !(4..=8).contains(&pin.len()) || !pin.bytes().all(|b| b.is_ascii_digit()) { return Err("Il PIN deve contenere da 4 a 8 cifre.".into()); }
    if pin != confirmation { return Err("I PIN non coincidono.".into()); }
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default().hash_password(pin.as_bytes(), &salt).map(|hash| hash.to_string()).map_err(|e| e.to_string())
}

fn save_hash(state: &AppState, hash: &str, first: bool) -> Result<(), String> {
    let target = state.security_path();
    let path = if first { target.clone() } else { target.with_extension(format!("{}.pending", chrono::Local::now().timestamp_nanos_opt().unwrap_or_default())) };
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|e| e.to_string())?;
    file.write_all(hash.as_bytes()).and_then(|_| file.sync_all()).map_err(|e| e.to_string())?;
    drop(file);
    if !first { fs::rename(&path, &target).map_err(|e| e.to_string())?; }
    Ok(())
}

#[tauri::command]
pub(crate) fn session_status(state: State<AppState>) -> Result<SessionStatus, String> {
    Ok(state.session.lock().map_err(|_| "Sessione non disponibile.")?.status())
}

#[tauri::command]
pub(crate) fn create_management_pin(state: State<AppState>, pin: String, confirmation: String) -> Result<SessionStatus, String> {
    let mut session = state.session.lock().map_err(|_| "Sessione non disponibile.")?;
    if session.hash.is_some() { return Err("Il PIN è già configurato.".into()); }
    let hash = hash_pin(&pin, &confirmation)?;
    save_hash(&state, &hash, true)?;
    session.hash = Some(hash); session.unlocked = true; session.last_activity = Instant::now();
    Ok(session.status())
}

#[tauri::command]
pub(crate) fn unlock_management(state: State<AppState>, pin: String) -> Result<SessionStatus, String> {
    let mut session = state.session.lock().map_err(|_| "Sessione non disponibile.")?;
    session.verify(&pin)?;
    session.unlocked = true; session.last_activity = Instant::now();
    Ok(session.status())
}

#[tauri::command]
pub(crate) fn lock_management(state: State<AppState>) -> Result<SessionStatus, String> {
    let mut session = state.session.lock().map_err(|_| "Sessione non disponibile.")?;
    session.unlocked = false;
    Ok(session.status())
}

#[tauri::command]
pub(crate) fn touch_management(state: State<AppState>) -> Result<(), String> {
    drop(management(&state)?); Ok(())
}

#[tauri::command]
pub(crate) fn change_management_pin(state: State<AppState>, current: String, pin: String, confirmation: String) -> Result<(), String> {
    let mut session = management(&state)?;
    session.verify(&current)?;
    let hash = hash_pin(&pin, &confirmation)?;
    save_hash(&state, &hash, false)?;
    session.hash = Some(hash);
    Ok(())
}

#[cfg(test)]
pub(crate) fn expire(state: &AppState) { state.session.lock().unwrap().last_activity = Instant::now() - IDLE; }
