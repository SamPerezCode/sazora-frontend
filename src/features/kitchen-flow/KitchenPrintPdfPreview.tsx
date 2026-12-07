import { useCallback, useState } from "react";

import { useAppShell } from "../../app/layout/shell-context";
import { PdfDocumentPreview } from "../../components/feedback/PdfDocumentPreview";
import { ApiError, requestPdf } from "../../lib/http/client";

import { hasPermission } from "../auth/utils/permissions";
import type { KitchenPrint } from "./kitchen-flow.schema";

interface Props {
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

export function KitchenPrintPdfPreview({ print, onClose }: Props) {
  const { session } = useAppShell();

  // Mantiene estable la selección durante los refrescos de la cuenta.
  const [selected] = useState(() => ({
    accessToken: session.accessToken,
    canRead: hasPermission(session, "kitchen.tickets.read"),
    ticketId: print.kitchenTicketId,
    printId: print.id,
    version: print.ticketVersion,
    type: print.printType,
  }));

  const load = useCallback(
    (paperWidth: 58 | 80, signal: AbortSignal) => {
      if (!selected.canRead) {
        return Promise.reject(
          new ApiError(
            403,
            "KITCHEN_PRINT_READ_FORBIDDEN",
            "Necesitas el permiso kitchen.tickets.read para consultar este PDF."
          )
        );
      }

      const ticketId = encodeURIComponent(selected.ticketId);
      const printId = encodeURIComponent(selected.printId);

      return requestPdf(
        `/kitchen-tickets/${ticketId}/prints/${printId}/pdf?paperWidth=${paperWidth}`,
        {
          accessToken: selected.accessToken,
          signal,
          cache: "no-store",
        }
      );
    },
    [selected]
  );

  return (
    <PdfDocumentPreview
      title={labels[selected.type]}
      description={`Comanda #${selected.ticketId} · Registro #${selected.printId} · Versión ${selected.version}. Consultar o descargar este documento no envía impresiones ni registra reimpresiones.`}
      filenamePrefix={`comanda-${selected.ticketId}-registro-${selected.printId}`}
      load={load}
      onClose={onClose}
    />
  );
}
