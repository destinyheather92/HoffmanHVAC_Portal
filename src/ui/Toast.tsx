// Toast notifications (ported from the construction prototype's Toast, typed).
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { faCircleCheck, faCircleExclamation, faXmark } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./components";

type ToastOpts = { sub?: string; tone?: "success" | "error"; details?: string[]; duration?: number };
type ToastFn = (title: string, opts?: ToastOpts) => void;

const ToastContext = createContext<{ toast: ToastFn }>({ toast: () => {} });
export const useToast = () => useContext(ToastContext).toast;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: string; title: string; sub?: string; tone: string; details?: string[] }[]>([]);
  const dismiss = useCallback((id: string) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const toast = useCallback<ToastFn>(
    (title, { sub, tone = "success", details, duration } = {}) => {
      const id = Math.random().toString(36).slice(2);
      setToasts((list) => [...list.slice(-2), { id, title, sub, tone, details }]);
      setTimeout(() => dismiss(id), duration ?? (tone === "error" ? 8000 : 4500));
    },
    [dismiss]
  );
  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone === "error" ? "error" : ""}`}>
            <Icon className="toast-icon" icon={t.tone === "error" ? faCircleExclamation : faCircleCheck} />
            <div className="grow">
              <div>{t.title}</div>
              {t.sub && <div className="toast-sub">{t.sub}</div>}
              {t.details && t.details.length > 1 && (
                <ul>
                  {t.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss">
              <Icon icon={faXmark} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
