import { useCallback, useId, useState } from "react";

import { useAppShell } from "../../app/layout/shell-context";
import { PdfDocumentPreview } from "../../components/feedback/PdfDocumentPreview";
import { BottomSheet } from "../../components/layout/BottomSheet";
import { Button } from "../../components/ui/Button";
import { ApiError, requestPdf } from "../../lib/http/client";

import { hasPermission } from "../auth/utils/permissions";
import { useCashResource } from "../cash/hooks/useCashResource";
import { getPrintTriggerSettings } from "../printing/services/print-trigger.service";

import type { KitchenPrint } from "./kitchen-flow.schema";

interface Props {
  locationId: string;
  print: {
    id: string;
    kitchenTicketId: string;
    ticketVersion: number;
    printType: KitchenPrint["printType"];
  };
  onClose: () => void;
}

const labels = {
  INITIAL: "Comanda inicial",
  MODIFICATION: "Modificación de comanda",
  REPRINT: "Reimpresión de comanda",
} as const;

export function KitchenPrintPdfPreview({
  locationId,
  print,
  onClose,
}: Props) {
  const { session } = useAppShell();
  const id = useId();

  // Mantener estable el contexto mientras esté abierto.
  const [selected] = useState(() => ({
    session,
    locationId,
    ticketId: print.kitchenTicketId,
    printId: print.id,
    version: print.ticketVersion,
    type: print.printType,
  }));

  const loadSettings = useCallback(
    (signal: AbortSignal) => {
      if (!selected.locationId) {
        throw new ApiError(
          400,
          "PRINT_LOCATION_REQUIRED",
          "No se pudo identificar la sede de la comanda."
        );
      }

      return getPrintTriggerSettings(
        selected.session,
        selected.locationId,
        signal
      );
    },
    [selected]
  );

  const settings = useCashResource(loadSettings);

  const loadPdf = useCallback(
    (paperWidth: 58 | 80, signal: AbortSignal) => {
      if (!hasPermission(selected.session, "kitchen.tickets.read")) {
        return Promise.reject(
          new ApiError(
            403,
            "KITCHEN_PRINT_READ_FORBIDDEN",
            "Necesitas kitchen.tickets.read para consultar este PDF."
          )
        );
      }

      return requestPdf(
        `/kitchen-tickets/${encodeURIComponent(
          selected.ticketId
        )}/prints/${encodeURIComponent(
          selected.printId
        )}/pdf?paperWidth=${paperWidth}`,
        {
          accessToken: selected.session.accessToken,
          signal,
          cache: "no-store",
        }
      );
    },
    [selected]
  );

  if (!settings.data) {
    return (
      <BottomSheet
        id={id}
        open
        variant="modal"
        title="Vista previa de comanda"
        onClose={onClose}
      >
        <div className="space-y-4">
          {settings.loading && (
            <p role="status" className="text-sm text-muted">
              Consultando el ancho configurado de esta sede…
            </p>
          )}

          {settings.error && (
            <>
              <p role="alert" className="text-sm text-danger">
                {settings.error}
              </p>

              <Button variant="secondary" onClick={settings.reload}>
                Reintentar configuración
              </Button>
            </>
          )}

          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </BottomSheet>
    );
  }

  return (
    <PdfDocumentPreview
      title={labels[selected.type]}
      description={`Comanda #${selected.ticketId} · Registro #${selected.printId} · Versión ${selected.version}. Consultar o descargar este documento no solicita impresión.`}
      filenamePrefix={`comanda-${selected.ticketId}-registro-${selected.printId}`}
      initialPaperWidth={settings.data.kitchenPaperWidth}
      load={loadPdf}
      onClose={onClose}
    />
  );
}
