// SPDX-License-Identifier: MIT
// A very small observable store (no dependency on a state library).
import { useEffect, useState } from 'preact/hooks';

export function createStore<T extends object>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

export function useStore<T extends object, R>(store: ReturnType<typeof createStore<T>>, sel: (s: T) => R): R {
  const [v, setV] = useState(() => sel(store.get()));
  useEffect(() => {
    const check = () => setV(() => sel(store.get()));
    check();
    const unsub = store.subscribe(check);
    return () => { unsub(); };
  }, [store]);
  return v;
}
