import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'smarking_demo_mode';
const SYNC_EVENT = 'smarking:demo-mode-change';

function readInitialDemoMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get('demo');
    if (param === '1') {
      sessionStorage.setItem(STORAGE_KEY, '1');
      return true;
    }
    if (param === '0') {
      sessionStorage.setItem(STORAGE_KEY, '0');
      return false;
    }
    return sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDemoModeGlobal(next: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(STORAGE_KEY, next ? '1' : '0');
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent<boolean>(SYNC_EVENT, { detail: next }));
}

export function useDemoMode() {
  const [demoMode, setDemoModeState] = useState<boolean>(readInitialDemoMode);

  const setDemoMode = useCallback((next: boolean) => {
    setDemoModeState(next);
    setDemoModeGlobal(next);
  }, []);

  const toggleDemoMode = useCallback(() => {
    setDemoModeState((prev) => {
      const next = !prev;
      setDemoModeGlobal(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const onSync = (e: Event) => {
      const ce = e as CustomEvent<boolean>;
      if (typeof ce.detail === 'boolean') {
        setDemoModeState(ce.detail);
      } else {
        setDemoModeState(readInitialDemoMode());
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const current = sessionStorage.getItem(STORAGE_KEY) === '1';
        setDemoModeGlobal(!current);
      }
    };

    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const param = params.get('demo');
      if (param === '1') setDemoModeGlobal(true);
      else if (param === '0') setDemoModeGlobal(false);
    };

    window.addEventListener(SYNC_EVENT, onSync);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener(SYNC_EVENT, onSync);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  return { demoMode, setDemoMode, toggleDemoMode };
}
