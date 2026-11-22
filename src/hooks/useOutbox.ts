'use client';
import { useCallback, useEffect, useState } from 'react';
import { db, flushOutbox } from '@/lib/offline/db';

export function useOutbox() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  const refresh = useCallback(async () => setPending(await db.outbox.count()), []);

  useEffect(() => {
    setOnline(navigator.onLine);
    const goOnline = () => {
      setOnline(true);
      flushOutbox().finally(refresh);
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);

    const timer = setInterval(() => {
      if (navigator.onLine) flushOutbox().finally(refresh);
      else refresh();
    }, 5000);
    refresh();

    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      clearInterval(timer);
    };
  }, [refresh]);

  return { online, pending, refresh };
}
