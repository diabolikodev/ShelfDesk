import { t } from "../lib/i18n";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type MouseEvent } from "react";
import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { api } from "../lib/api";
import type { SessionStatus } from "../types";
import { Modal } from "./Modal";

const message = t("Per modificare il catalogo devi sbloccare la modalità Gestione.");
const initial: SessionStatus = { configured: false, unlocked: false, retry_after_seconds: 0 };
const ManagementContext = createContext({ status: initial, unlock: () => {}, change: () => {}, lock: async () => {}, guardClick: (_event: MouseEvent) => {} });
export const useManagement = () => useContext(ManagementContext);

export function ManagementProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState(initial);
  const [dialog, setDialog] = useState<"unlock" | "change" | null>(null);
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [current, setCurrent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState(false);
  const lastTouch = useRef(0);
  const statusRequest = useRef(0);
  const refresh = async () => {
    const request = ++statusRequest.current;
    try { const value = await api.session(); if (request === statusRequest.current) { setStatus(value); setReady(true); } }
    catch (e) { if (request === statusRequest.current) { setError(String(e)); setReady(false); } }
  };
  const show = (kind: "unlock" | "change") => { setPin(""); setConfirmation(""); setCurrent(""); setError(""); setDialog(kind); void refresh(); };
  useEffect(() => {
    void refresh();
    const required = () => { setStatus((value) => ({ ...value, unlocked: false })); setNotice(true); show("unlock"); };
    window.addEventListener("management-required", required);
    const timer = window.setInterval(refresh, 15000);
    return () => { window.removeEventListener("management-required", required); window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!status.unlocked) return;
    const activity = () => {
      if (Date.now() - lastTouch.current < 30000) return;
      lastTouch.current = Date.now();
      void api.touch().catch(() => { void refresh(); });
    };
    const events = ["pointerdown", "keydown", "wheel", "pointermove"];
    events.forEach((name) => window.addEventListener(name, activity, { passive: true }));
    return () => events.forEach((name) => window.removeEventListener(name, activity));
  }, [status.unlocked]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (dialog === "change") { await api.changePin(current, pin, confirmation); }
      else { const value = status.configured ? await api.unlock(pin) : await api.createPin(pin, confirmation); statusRequest.current++; setStatus(value); }
      setDialog(null); setNotice(false); setPin(""); setCurrent(""); setConfirmation("");
    } catch (e) { setError(String(e)); await refresh(); }
    finally { setBusy(false); }
  };
  const changing = dialog === "change";
  const creating = !status.configured;
  const guardClick = (event: MouseEvent) => {
    if (!status.unlocked && (event.target as HTMLElement).closest("[data-management]")) {
      event.preventDefault(); event.stopPropagation(); setNotice(true); show("unlock");
    }
  };
  return <ManagementContext.Provider value={{ status, unlock: () => { setNotice(false); show("unlock"); }, change: () => show("change"),
    lock: async () => { try { const value = await api.lock(); statusRequest.current++; setStatus(value); } catch (e) { show("unlock"); setError(String(e)); } }, guardClick }}>
    {children}
    <Modal open={!!dialog} title={changing ? t("Cambia PIN gestione") : creating ? t("Crea PIN gestione") : t("Sblocca gestione")} onClose={() => { if (!busy) { setDialog(null); setPin(""); setCurrent(""); setConfirmation(""); } }} width="460px">
      <form onSubmit={submit} className="pin-form">
        <p className="hint">{notice ? message : changing ? t("Conferma il PIN attuale e scegli il nuovo PIN.") : creating ? t("Scegli un PIN numerico da 4 a 8 cifre per proteggere le modifiche al catalogo.") : t("Inserisci il PIN per abilitare le modifiche al catalogo.")}</p>
        {changing && <label className="field"><span>{t("PIN attuale")}</span><input autoFocus type="password" inputMode="numeric" autoComplete="off" required maxLength={8} value={current} onChange={(e) => setCurrent(e.target.value)} /></label>}
        <label className="field"><span>{changing ? t("Nuovo PIN") : t("PIN gestione")}</span><input autoFocus={!changing} name="management-pin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} autoComplete="off" required value={pin} onChange={(e) => setPin(e.target.value)} /></label>
        {(creating || changing) && <label className="field"><span>{t("Conferma PIN")}</span><input name="management-confirmation" type="password" inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} autoComplete="off" required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></label>}
        {error && <p className="inline-warning" role="alert">{error}</p>}
        <div className="modal-actions"><button type="button" className="secondary" disabled={busy} onClick={() => { setDialog(null); setPin(""); setCurrent(""); setConfirmation(""); }}>{t("Annulla")}</button><button className="primary" type="submit" disabled={busy || !ready}><LockKeyholeOpen size={17} />{busy ? t("Verifica...") : changing ? t("Salva nuovo PIN") : creating ? t("Crea PIN e sblocca") : t("Sblocca gestione")}</button></div>
      </form>
    </Modal>
  </ManagementContext.Provider>;
}

export function ManagementIndicator() {
  const { status, unlock, lock } = useManagement();
  const Icon = status.unlocked ? LockKeyholeOpen : LockKeyhole;
  return <div className="management-indicator"><span><Icon size={16} />{status.unlocked ? t("GESTIONE") : t("CONSULTAZIONE")}</span><button className="ghost" onClick={() => status.unlocked ? void lock() : unlock()}>{status.unlocked ? t("Blocca") : t("Sblocca gestione")}</button></div>;
}

export function SecuritySection() {
  const { status, change } = useManagement();
  return status.unlocked ? <section className="panel security-section"><div><LockKeyhole size={19} /><h2>{t("Sicurezza")}</h2></div><button className="secondary" data-management onClick={change}>{t("Cambia PIN gestione")}</button><p className="hint">{t("La gestione si blocca dopo 15 minuti senza attività e a ogni riavvio.")}</p></section> : null;
}
