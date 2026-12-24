import { useEffect, useState } from 'react';

function readDocumentHidden(): boolean {
  try {
    return typeof document !== 'undefined' ? Boolean(document.hidden) : false;
  } catch {
    return false;
  }
}

/**
 * Tracks browser tab / page visibility across `visibilitychange`, `pagehide`, and `pageshow`.
 * Returns `true` whenever the page is hidden in the background so rendering, audio, timers,
 * countdowns, and animations can all pause cleanly and resume without drift.
 */
export function useBackgroundPause(): boolean {
  const [isBackgroundPaused, setIsBackgroundPaused] = useState<boolean>(() => readDocumentHidden());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }

    const onVisibilityChange = () => {
      setIsBackgroundPaused(readDocumentHidden());
    };

    const onPageHide = () => {
      setIsBackgroundPaused(true);
    };

    const onPageShow = () => {
      setIsBackgroundPaused(readDocumentHidden());
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);

    // Sync immediately in case visibility changed before effect attachment
    setIsBackgroundPaused(readDocumentHidden());

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  return isBackgroundPaused;
}

export default useBackgroundPause;
