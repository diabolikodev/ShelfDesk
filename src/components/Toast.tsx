import { t } from "../lib/i18n";
import { CheckCircle2, AlertCircle, X } from "lucide-react";

export type ToastState = { type: "success" | "error"; message: string } | null;

export function Toast({ toast, clear }: { toast: ToastState; clear: () => void }) {
  if (!toast) return null;
  return (
    <div className={`toast ${toast.type}`}>
      {toast.type === "success" ? <CheckCircle2 size={19} /> : <AlertCircle size={19} />}
      <span>{toast.message}</span>
      <button onClick={clear} aria-label={t("Chiudi")}><X size={16} /></button>
    </div>
  );
}
