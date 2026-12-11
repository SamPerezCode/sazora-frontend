import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";

import {
  completeSaleAutoPrint,
  readSaleAutoPrint,
  subscribeSaleAutoPrint,
} from "../services/sale-auto-print.service";

function read(
  session: Parameters<typeof readSaleAutoPrint>[0],
  locationId: string,
  orderId: string
) {
  try {
    return {
      intention: readSaleAutoPrint(session, locationId, orderId),
      error: "",
    };
  } catch {
    return {
      intention: null,
      error: "No pudimos consultar la impresión del comprobante.",
    };
  }
}

export function SaleAutoPrintStatus({
  locationId,
  orderId,
}: {
  locationId: string;
  orderId: string;
}) {
  const { session } = useAppShell();

  const [snapshot, setSnapshot] = useState(() =>
    read(session, locationId, orderId)
  );

  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = subscribeSaleAutoPrint(() => {
      setSnapshot(read(session, locationId, orderId));
    });

    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [session, locationId, orderId]);

  async function refresh() {
    if (lock.current) return;

    lock.current = true;
    setBusy(true);

    try {
      await completeSaleAutoPrint(session, locationId, orderId);
    } finally {
      lock.current = false;

      if (mounted.current) {
        setSnapshot(read(session, locationId, orderId));
        setBusy(false);
      }
    }
  }

  const intention = snapshot.intention;

  if (!intention && !snapshot.error) return null;

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-outline bg-surface p-3">
      <p role="status" className="text-sm text-heading">
        {snapshot.error || intention?.message}
      </p>

      {intention?.jobState === "QUEUED" && (
        <p className="text-xs text-muted">
          Si tarda, comprueba que Sazora Print Agent esté abierto y el
          modo automático activo.
        </p>
      )}

      {intention && intention.state !== "SKIPPED" && (
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          loadingText="Consultando…"
          onClick={() => void refresh()}
        >
          <RefreshCw size={16} aria-hidden="true" />
          {intention.jobId
            ? "Actualizar estado"
            : "Recuperar impresión del comprobante"}
        </Button>
      )}
    </div>
  );
}
