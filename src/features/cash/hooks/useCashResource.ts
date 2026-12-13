import { useCallback, useEffect, useRef, useState } from "react";

type CashResourceOptions = {
  keepPreviousData?: boolean;
  scopeKey?: string;
};

export function useCashResource<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  options?: CashResourceOptions
) {
  const keepPreviousData = options?.keepPreviousData ?? false;
  const scopeKey = options?.scopeKey;

  const [revision, setRevision] = useState(0);

  const [snapshot, setSnapshot] = useState<{
    loader: typeof loader;
    revision: number;
    scopeKey?: string;
    data?: T;
    error?: string;
  }>();

  const controller = useRef<AbortController | null>(null);

  const reload = useCallback(() => {
    controller.current?.abort();
    setRevision((value) => value + 1);
  }, []);

  // Accept an authoritative response after a mutation. An older read must not
  // overwrite the configuration that was just verified with the backend.
  const replaceData = useCallback(
    (data: T) => {
      controller.current?.abort();
      setSnapshot({ loader, revision, scopeKey, data });
    },
    [loader, revision, scopeKey]
  );

  useEffect(() => {
    const current = new AbortController();
    controller.current = current;

    void loader(current.signal)
      .then((data) => {
        if (!current.signal.aborted) {
          setSnapshot({ loader, revision, scopeKey, data });
        }
      })
      .catch((cause: unknown) => {
        if (!current.signal.aborted) {
          setSnapshot((previous) => ({
            loader,
            revision,
            scopeKey,
            data:
              keepPreviousData &&
              previous?.scopeKey === scopeKey &&
              (scopeKey !== undefined || previous?.loader === loader)
                ? previous?.data
                : undefined,
            error:
              cause instanceof Error
                ? cause.message
                : "No se pudo consultar.",
          }));
        }
      });

    return () => current.abort();
  }, [loader, revision, scopeKey, keepPreviousData]);

  const current =
    snapshot?.loader === loader &&
    snapshot.revision === revision &&
    snapshot.scopeKey === scopeKey;

  const sameScope =
    !!snapshot &&
    snapshot.scopeKey === scopeKey &&
    (scopeKey !== undefined || snapshot.loader === loader);

  return {
    data:
      current || (keepPreviousData && sameScope)
        ? snapshot?.data
        : undefined,
    error: current ? snapshot.error : undefined,
    loading: !current,
    reload,
    replaceData,
  };
}
