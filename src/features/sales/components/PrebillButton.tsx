import { useCallback, useState } from "react";
import { FileText } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { PdfDocumentPreview } from "../../../components/feedback/PdfDocumentPreview";

import { PrebillPrintAction } from "../../printing/components/PrebillPrintAction";

import {
  getDurablePrebillAttempt,
  loadPrebillPdf,
  type PaperWidth,
} from "../services/prebill.service";

interface PrebillButtonProps {
  accessToken: string;
  orderId: string;
  locationId: string;
  revision: string;
  disabled?: boolean;
  className?: string;
  onClosed?: () => void;
}

interface PreviewContext {
  accessToken: string;
  orderId: string;
  locationId: string;
  revision: string;
  scope: string;
}

export function PrebillButton({
  accessToken,
  orderId,
  locationId,
  revision,
  disabled = false,
  className,
  onClosed,
}: PrebillButtonProps) {
  const { session } = useAppShell();

  const [preview, setPreview] = useState<PreviewContext | null>(null);

  const [documents, setDocuments] = useState<
    Partial<Record<PaperWidth, string>>
  >({});

  const load = useCallback(
    async (paperWidth: PaperWidth, signal: AbortSignal) => {
      if (!preview) {
        throw new Error("No hay una precuenta seleccionada.");
      }

      const attempt = await getDurablePrebillAttempt(
        preview.scope,
        preview.revision,
        paperWidth
      );

      signal.throwIfAborted();

      const blob = await loadPrebillPdf(
        preview.accessToken,
        preview.orderId,
        paperWidth,
        attempt,
        signal
      );

      signal.throwIfAborted();

      if (!attempt.prebillId) {
        throw new Error("No se pudo identificar la precuenta.");
      }

      const prebillId = attempt.prebillId;

      setDocuments((previous) => ({
        ...previous,
        [paperWidth]: prebillId,
      }));

      return blob;
    },
    [preview]
  );

  function open() {
    if (disabled || preview) return;

    setDocuments({});

    setPreview({
      accessToken,
      orderId,
      locationId,
      revision,
      scope: JSON.stringify([
        session.user.id,
        session.business.id,
        session.membership.id,
        locationId,
        orderId,
      ]),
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
              ? "La cuenta cambió. Esta precuenta conserva los datos de su emisión. Cierra y vuelve a abrir para solicitar una actualizada. No acredita un pago y no es una factura electrónica."
              : "Documento informativo previo al pago. No acredita un pago y no es una factura electrónica."
          }
          filenamePrefix={`precuenta-orden-${preview.orderId}`}
          load={load}
          onClose={close}
          renderPrintAction={(paperWidth, ready) => (
            <PrebillPrintAction
              key={`${preview.scope}:${paperWidth}`}
              orderId={preview.orderId}
              locationId={preview.locationId}
              prebillId={documents[paperWidth]}
              paperWidth={paperWidth}
              ready={ready}
              accountChanged={accountChanged}
            />
          )}
        />
      )}
    </>
  );
}
