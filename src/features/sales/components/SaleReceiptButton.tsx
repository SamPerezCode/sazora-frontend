import { useCallback, useState } from "react";
import { FileText } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { PdfDocumentPreview } from "../../../components/feedback/PdfDocumentPreview";

import { hasPermission } from "../../auth/utils/permissions";
import { saleLabels } from "../schemas/financial-sales.schema";

import {
  loadSaleReceiptPdf,
  type ReceiptPaperWidth,
  type ReceiptSaleStatus,
} from "../services/sale-receipt.service";

interface Props {
  saleId: string;
  status: ReceiptSaleStatus;
  disabled?: boolean;
}

interface PreviewContext {
  accessToken: string;
  businessId: string;
  saleId: string;
  canIssue: boolean;
}

export function SaleReceiptButton({
  saleId,
  status,
  disabled = false,
}: Props) {
  const { session } = useAppShell();

  const [preview, setPreview] = useState<PreviewContext | null>(null);

  const [documentStatus, setDocumentStatus] =
    useState<ReceiptSaleStatus | null>(null);

  const canRead = hasPermission(session, "orders.read");
  const canManage = hasPermission(session, "orders.manage");

  // Solo cambia al abrir o cerrar el visor.
  // Los refrescos de la pantalla no reinician el PDF.
  const load = useCallback(
    (paperWidth: ReceiptPaperWidth, signal: AbortSignal) => {
      if (!preview) {
        return Promise.reject(
          new Error("No hay una venta seleccionada.")
        );
      }

      return loadSaleReceiptPdf({
        ...preview,
        paperWidth,
        signal,
        onStatus: (nextStatus) => {
          if (!signal.aborted) {
            setDocumentStatus(nextStatus);
          }
        },
      });
    },
    [preview]
  );

  function open() {
    if (disabled || preview || !canRead) return;

    setDocumentStatus(null);

    setPreview({
      accessToken: session.accessToken,
      businessId: session.business.id,
      saleId,
      canIssue: canManage && status === "COMPLETED",
    });
  }

  if (!canRead) return null;

  const currentStatus =
    status !== "COMPLETED" ? status : (documentStatus ?? status);

  const description =
    currentStatus === "COMPLETED"
      ? "Comprobante de venta. No es una factura electrónica. Consultar este documento no registra nuevos cobros."
      : `Estado actual de la venta: ${saleLabels[currentStatus]}. El PDF conserva los datos originales de emisión y no acredita que la venta continúe vigente. No es una factura electrónica.`;

  return (
    <>
      <Button
        variant="secondary"
        disabled={disabled || preview !== null}
        onClick={open}
      >
        <FileText size={16} aria-hidden="true" />
        Ver comprobante
      </Button>

      {preview !== null && (
        <PdfDocumentPreview
          title="Comprobante de venta"
          description={description}
          filenamePrefix={`comprobante-venta-${preview.saleId}`}
          load={load}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}
