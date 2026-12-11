import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import type { SalesScope } from "../../sales/services/sales.service";

import {
  printSavedCancellation,
  readCancellationPrints,
  resumeCancellationPrint,
  subscribeCancellationPrints,
} from "../services/kitchen-cancellation-print.service";

function read(
  session: Parameters<typeof readCancellationPrints>[0],
  scope: SalesScope,
  orderId: string
) {
  try {
    return {
      records: readCancellationPrints(session, scope, orderId),
      error: "",
    };
  } catch {
    return {
      records: [] as ReturnType<typeof readCancellationPrints>,
      error: "No pudimos consultar las impresiones de cancelación.",
    };
  }
}

export function KitchenCancellationPrintStatus({
  scope,
  orderId,
}: {
  scope: SalesScope;
  orderId: string;
}) {
  const { session } = useAppShell();

  const [snapshot, setSnapshot] = useState(() =>
    read(session, scope, orderId)
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);

  useEffect(
    () =>
      subscribeCancellationPrints(() => {
        setSnapshot(read(session, scope, orderId));
      }),
    [session, scope, orderId]
  );

  async function recover(id: string) {
    if (lock.current) return;

    lock.current = true;
    setBusy(true);
    setError("");

    try {
      await resumeCancellationPrint(session, scope, orderId, id);

      setSnapshot(read(session, scope, orderId));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No pudimos recuperar la impresión."
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const latest = snapshot.records[0];

  if (!latest && !snapshot.error) return null;

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-outline bg-surface p-3">
      <strong className="block text-sm text-heading">
        Impresión de cancelaciones
      </strong>

      <p role="status" className="text-sm text-muted">
        {snapshot.error || latest?.message}
      </p>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {snapshot.records
        .filter(
          (record) => record.confirmed && record.state !== "DONE"
        )
        .map((record) => (
          <Button
            key={record.id}
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void recover(record.id)}
          >
            Recuperar impresión pendiente
          </Button>
        ))}
    </div>
  );
}

export function KitchenSavedCancellationButton({
  scope,
  orderId,
  ticketId,
}: {
  scope: SalesScope;
  orderId: string;
  ticketId: string;
}) {
  const { session } = useAppShell();

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);

  async function print() {
    if (lock.current) return;

    lock.current = true;
    setBusy(true);
    setMessage("");

    try {
      setMessage(
        await printSavedCancellation(
          session,
          scope,
          orderId,
          ticketId
        )
      );
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "No pudimos recuperar la cancelación."
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <Button
        size="compact"
        variant="secondary"
        loading={busy}
        loadingText="Consultando…"
        onClick={() => void print()}
      >
        <Printer size={16} aria-hidden="true" />
        Imprimir cancelación pendiente
      </Button>

      {message && (
        <p role="status" className="text-xs text-muted">
          {message}
        </p>
      )}
    </div>
  );
}
