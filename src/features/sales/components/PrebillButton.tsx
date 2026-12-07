import { useCallback, useRef, useState } from "react";
import { FileText } from "lucide-react";

import { Button } from "../../../components/ui/Button";
import { PdfDocumentPreview } from "../../../components/feedback/PdfDocumentPreview";

import {
  loadPrebillPdf,
  type PaperWidth,
  type PrebillAttempt,
} from "../services/prebill.service";

interface PrebillButtonProps {
  accessToken: string;
  orderId: string;
  revision: string;
  disabled?: boolean;
  className?: string;
  onClosed?: () => void;
}

interface PreviewContext {
  accessToken: string;
  orderId: string;
  revision: string;
}

export function PrebillButton({
  accessToken,
  orderId,
  revision,
  disabled = false,
  className,
  onClosed,
}: PrebillButtonProps) {
  const [preview, setPreview] = useState<PreviewContext | null>(null);

  const requests = useRef(new Map<string, PrebillAttempt>());

  // El contexto se captura al pulsar el botón y permanece estable
  // durante las actualizaciones automáticas de la cuenta.
  const load = useCallback(
    (paperWidth: PaperWidth, signal: AbortSignal) => {
      if (!preview) {
        return Promise.reject(
          new Error("No hay una precuenta seleccionada.")
        );
      }

      const key = JSON.stringify([
        preview.orderId,
        preview.revision,
        paperWidth,
      ]);

      let request = requests.current.get(key);

      if (!request) {
        request = {
          idempotencyKey: crypto.randomUUID(),
          started: false,
        };

        requests.current.set(key, request);
      }

      return loadPrebillPdf(
        preview.accessToken,
        preview.orderId,
        paperWidth,
        request,
        signal
      );
    },
    [preview]
  );

  function open() {
    if (disabled || preview) return;

    setPreview({
      accessToken,
      orderId,
      revision,
    });
  }

  function close() {
    setPreview(null);
    onClosed?.();
  }

  const accountChanged =
    preview !== null && preview.revision !== revision;

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className={className}
        disabled={disabled || preview !== null}
        onClick={open}
      >
        <FileText size={16} aria-hidden="true" />
        Ver precuenta
      </Button>

      {preview !== null && (
        <PdfDocumentPreview
          title="Precuenta"
          description={
            accountChanged
              ? "La cuenta cambió mientras consultabas este documento. Esta precuenta conserva los datos de su emisión. Cierra y vuelve a abrir para solicitar una actualizada. No acredita un pago y no es una factura electrónica."
              : "Documento informativo previo al pago. No acredita un pago y no es una factura electrónica."
          }
          filenamePrefix={`precuenta-orden-${preview.orderId}`}
          load={load}
          onClose={close}
        />
      )}
    </>
  );
}
