import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

type ToastTone = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  message: string;
  detail?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone, detail?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info', detail?: string) => {
      const id = ++idRef.current;
      setItems((prev) => [...prev.slice(-3), { id, message, detail, tone }]);
      window.setTimeout(() => dismiss(id), tone === 'error' ? 10000 : 6000);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ showToast }), [showToast]);

  const tones: Record<ToastTone, { box: string; icon: ReactNode }> = {
    info: {
      box: 'border-brand-200 bg-white text-slate-800 dark:border-brand-800 dark:bg-slate-900 dark:text-slate-100',
      icon: <Info className="h-4 w-4 shrink-0 text-brand-600" />,
    },
    success: {
      box: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100',
      icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />,
    },
    error: {
      box: 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100',
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />,
    },
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-20 right-3 z-[100] flex w-[min(380px,calc(100vw-1.5rem))] flex-col gap-2 sm:bottom-4 sm:right-4 lg:bottom-4">
        {items.map((item) => (
          <div
            key={item.id}
            role="alert"
            className={`pointer-events-auto flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm shadow-lg ${tones[item.tone].box}`}
          >
            {tones[item.tone].icon}
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-snug">{item.message}</p>
              {item.detail && <p className="mt-0.5 break-words text-xs opacity-80">{item.detail}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="rounded p-0.5 opacity-60 hover:opacity-100"
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
