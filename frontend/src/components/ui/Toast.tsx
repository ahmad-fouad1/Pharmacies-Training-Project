import { useCallback, useEffect, useRef, useState } from 'react';

import { Icon } from './Icons';

type ToastTone = 'success' | 'error';

interface ToastState {
  message: string;
  tone: ToastTone;
}

export function useToast(duration = 3200) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      setToast({ message, tone });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), duration);
    },
    [duration],
  );

  const toastNode = (
    <div
      className={`toast${toast ? ' is-visible' : ''}${toast?.tone === 'error' ? ' toast-error' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span className="toast-icon">
        <Icon name={toast?.tone === 'error' ? 'close' : 'check'} />
      </span>
      <span>{toast?.message}</span>
    </div>
  );

  return { show, toastNode };
}
