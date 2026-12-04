'use client';

import { useSyncExternalStore } from 'react';

/**
 * useMounted — returns `false` during SSR and the initial hydration render,
 * then `true` afterwards. The React-recommended replacement for the
 * `useEffect(() => setMounted(true), [])` pattern (which trips the
 * `react-hooks/set-state-in-effect` rule).
 */
const emptySubscribe = () => () => {};
export function useMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true, // client snapshot
    () => false, // server snapshot
  );
}
