import { useSyncExternalStore } from 'react';

/**
 * App-wide count of in-flight data loads. Kept outside React context so a load starting or finishing only re-renders the
 * components that subscribe (the top progress bar and the content dimmer), not the whole dashboard.
 */
let inflight = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(l => l());
}

export function trackLoad<T>(p: Promise<T>): Promise<T> {
  inflight += 1;
  emit();
  const done = () => {
    inflight = Math.max(0, inflight - 1);
    emit();
  };
  p.then(done, done);
  return p;
}

export function subscribeLoading(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function isLoading() {
  return inflight > 0;
}

export function useIsLoading() {
  return useSyncExternalStore(subscribeLoading, isLoading, isLoading);
}

/** Resolves the next time no loads are in flight (immediately if already idle, after a tick so new loads can register). */
export function whenIdle(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(() => {
      if (!isLoading()) return resolve();
      const off = subscribeLoading(() => {
        if (!isLoading()) {
          off();
          resolve();
        }
      });
    }, 50);
  });
}
