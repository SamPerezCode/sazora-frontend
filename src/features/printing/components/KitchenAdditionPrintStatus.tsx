import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import type { SalesScope } from "../../sales/services/sales.service";

import {
  printSavedAddition,
  readAdditionPrints,
  resumeAdditionPrint,
  subscribeAdditionPrints,
} from "../services/kitchen-addition-print.service";

function read(
  session: Parameters<typeof readAdditionPrints>[0],
  scope: SalesScope,
  orderId: string
) {
  try {
    return {
      records: readAdditionPrints(session, scope, orderId),
      error: "",
    };
  } catch {
    return {
      records: [] as ReturnType<typeof readAdditionPrints>,
      error: "No pudimos consultar las impresiones de adiciones.",
    };
  }
}

export function KitchenAdditionPrintStatus({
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
      subscribeAdditionPrints(() => {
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
      await resumeAdditionPrint(session, scope, orderId, id);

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
  const pending = snapshot.records.filter(
    (record) => record.state !== "DONE"
  );

  if (!latest && !snapshot.error) return null;

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-outline bg-surface p-3">
      <strong className="block text-sm text-heading">
        Impresión de adiciones
      </strong>

      <p role="status" className="text-sm text-muted">
        {snapshot.error || latest?.message}
      </p>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {pending.map((record) => (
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

export function KitchenSavedAdditionButton({
  scope,
  orderId,
  ticketId,
  printId,
}: {
  scope: SalesScope;
  orderId: string;
  ticketId: string;
  printId: string;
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
        await printSavedAddition(
          session,
          scope,
          orderId,
          ticketId,
          printId
        )
      );
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "No pudimos consultar la impresión."
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-2">
      <Button
        size="compact"
        variant="secondary"
        loading={busy}
        loadingText="Procesando…"
        onClick={() => void print()}
      >
        <Printer size={16} aria-hidden="true" />
        Solicitar impresión de adición
      </Button>

      {message && (
        <p role="status" className="text-xs text-muted">
          {message}
        </p>
      )}
    </div>
  );
}
