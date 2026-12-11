import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { z } from "zod";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { hasEveryPermission } from "../../auth/utils/permissions";

import {
  printTriggerInputSchema,
  printTriggerMessage,
  requestPrintTrigger,
} from "../services/print-trigger.service";

interface Props {
  orderId: string;
  locationId: string;
  prebillId?: string;
  paperWidth: 58 | 80;
  ready: boolean;
  accountChanged: boolean;
}

const intentionSchema = z.object({
  body: printTriggerInputSchema,
  pending: z.boolean(),
  message: z.string(),
  requestKey: z.string().optional(),
  jobId: z.string().optional(),
});

type Intention = z.infer<typeof intentionSchema>;

function readIntentions(prefix: string) {
  const records: Array<{ key: string; value: Intention }> = [];

  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);

    if (!key?.startsWith(prefix)) continue;

    const raw = localStorage.getItem(key);
    if (!raw) continue;

    records.push({
      key,
      value: intentionSchema.parse(JSON.parse(raw)),
    });
  }

  return records;
}

export function PrebillPrintAction({
  orderId,
  locationId,
  prebillId,
  paperWidth,
  ready,
  accountChanged,
}: Props) {
  const { session } = useAppShell();

  const prefix =
    "sazora.prebill-print.v1:" +
    JSON.stringify([
      session.user.id,
      session.business.id,
      session.membership.id,
      locationId,
      orderId,
    ]) +
    ":";

  const [snapshot, setSnapshot] = useState(() => {
    try {
      return {
        records: readIntentions(prefix),
        error: "",
      };
    } catch {
      return {
        records: [] as ReturnType<typeof readIntentions>,
        error:
          "No pudimos leer las solicitudes guardadas. Revisa el almacenamiento del navegador.",
      };
    }
  });

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const lock = useRef(false);
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);

  const allowed = hasEveryPermission(session, [
    "print.jobs.create",
    "orders.read",
  ]);

  const access = session.authorization.locationAccess;

  const locationAllowed =
    access.hasGlobalAccess ||
    access.locations.some((location) => location.id === locationId);

  const currentKey = prebillId
    ? `${prefix}${prebillId}:${paperWidth}`
    : "";

  const previous = snapshot.records.find(
    (record) => record.key === currentKey
  );

  const recoverable = snapshot.records.filter(
    (record) => record.value.pending && record.key !== currentKey
  );

  async function submit(key: string, intention: Intention) {
    if (
      lock.current ||
      !allowed ||
      !locationAllowed ||
      snapshot.error
    ) {
      return;
    }

    lock.current = true;
    setBusy(true);
    setMessage("");

    const current = new AbortController();
    controller.current = current;

    try {
      // Si no se puede persistir, no solicitar impresión.
      localStorage.setItem(
        key,
        JSON.stringify({
          ...intention,
          pending: true,
        })
      );

      if (mounted.current) {
        setSnapshot({
          records: readIntentions(prefix),
          error: "",
        });
      }

      const result = await requestPrintTrigger(
        session,
        intention.body,
        current.signal
      );

      const resultMessage = printTriggerMessage(result);

      const saved: Intention = {
        body: intention.body,
        pending: false,
        message: resultMessage,
        requestKey: result.requestKey,
        ...(result.job ? { jobId: result.job.jobId } : {}),
      };

      localStorage.setItem(key, JSON.stringify(saved));

      if (mounted.current) {
        setSnapshot({
          records: readIntentions(prefix),
          error: "",
        });
        setMessage(resultMessage);
      }
    } catch {
      if (mounted.current) {
        setMessage(
          "No pudimos confirmar la solicitud. Reintenta la misma solicitud; no cambies de documento para recuperarla."
        );

        try {
          setSnapshot({
            records: readIntentions(prefix),
            error: "",
          });
        } catch {
          setSnapshot((previousSnapshot) => ({
            ...previousSnapshot,
            error:
              "No pudimos consultar el registro local. Revisa el almacenamiento antes de continuar.",
          }));
        }
      }
    } finally {
      lock.current = false;

      if (controller.current === current) {
        controller.current = null;
      }

      if (mounted.current) setBusy(false);
    }
  }

  function printSelected() {
    if (!prebillId || !ready || !currentKey) return;

    const existing = snapshot.records.find(
      (record) => record.key === currentKey
    );

    // Una nueva impresión de un documento ya solicitado
    // no se convierte en copia. El backend recupera el trabajo.
    const intention: Intention = existing?.value ?? {
      body: {
        trigger: "PREBILL_PRINT",
        source: {
          type: "PREBILL",
          orderId,
          prebillId,
        },
        paperWidth,
      },
      pending: true,
      message: "",
    };

    void submit(currentKey, intention);
  }

  return (
    <div className="w-full space-y-3">
      {accountChanged && (
        <p role="status" className="text-sm text-muted">
          La cuenta cambió. Esta acción imprime la precuenta
          seleccionada, con los datos de su emisión.
        </p>
      )}

      {snapshot.error && (
        <p role="alert" className="text-sm text-danger">
          {snapshot.error}
        </p>
      )}

      {!allowed && (
        <p className="text-sm text-muted">
          Necesitas print.jobs.create y orders.read para imprimir.
        </p>
      )}

      {!locationAllowed && (
        <p role="alert" className="text-sm text-danger">
          No tienes acceso a la sede de esta cuenta.
        </p>
      )}

      {recoverable.map((record) => (
        <div
          key={record.key}
          className="rounded-xl border border-outline p-3"
        >
          <p className="mb-2 text-sm text-muted">
            Hay una solicitud anterior sin confirmar, de{" "}
            {record.value.body.paperWidth} mm.
          </p>

          <Button
            size="sm"
            variant="secondary"
            disabled={
              busy || !allowed || !locationAllowed || !!snapshot.error
            }
            onClick={() => void submit(record.key, record.value)}
          >
            Recuperar solicitud anterior
          </Button>
        </div>
      ))}

      {(message || previous?.value.message) && (
        <p role="status" className="text-sm text-heading">
          {message || previous?.value.message}
        </p>
      )}

      <div className="flex justify-end">
        <Button
          variant="secondary"
          loading={busy}
          loadingText="Solicitando impresión…"
          disabled={
            !ready ||
            !prebillId ||
            !allowed ||
            !locationAllowed ||
            !!snapshot.error
          }
          onClick={printSelected}
        >
          <Printer size={18} aria-hidden="true" />
          {previous
            ? previous.value.pending
              ? "Recuperar solicitud"
              : "Consultar solicitud original"
            : "Imprimir precuenta"}
        </Button>
      </div>
    </div>
  );
}
