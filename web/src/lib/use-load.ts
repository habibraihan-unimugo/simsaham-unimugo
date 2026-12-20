"use client";

import { useCallback, useEffect, useState } from "react";

interface Result<T> {
  data: T | null;
  error: unknown;
}

/** Mengambil data saat komponen tampil. `load` harus stabil (useCallback). */
export function useLoad<T>(load: () => PromiseLike<Result<T>>) {
  const [state, setState] = useState<{ data: T | null; loaded: boolean; failed: boolean }>({ data: null, loaded: false, failed: false });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    const fail = () => current && setState((old) => ({ ...old, failed: true }));
    load().then(({ data, error }) => {
      if (error) fail();
      else if (current) setState({ data, loaded: true, failed: false });
    }, fail);
    return () => {
      current = false;
    };
  }, [load, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, reload };
}
