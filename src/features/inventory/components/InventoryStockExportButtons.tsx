import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { useAppShell } from "../../../app/layout/shell-context";
import { hasPermission } from "../../auth/utils/permissions";
import {
  downloadStockExcel,
  type StockExportFilters,
  type StockExportMode,
} from "../services/inventory-stock-export.service";
import { Button } from "./InventoryButton";
export function InventoryStockExportButtons({
  filters,
}: {
  filters: StockExportFilters;
}) {
  const { session } = useAppShell();
  const [busy, setBusy] = useState<StockExportMode | null>(null);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );
  if (!hasPermission(session, "inventory.reports.read")) return null;
  async function download(mode: StockExportMode) {
    if (request.current) return;
    const current = new AbortController();
    request.current = current;
    setBusy(mode);
    setError("");
    try {
      const result = await downloadStockExcel(
        session,
        mode,
        filters,
        current.signal,
      );
      if (current.signal.aborted) return;
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = result.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      if (!current.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "No fue posible descargar el informe.",
        );
    } finally {
      if (request.current === current) {
        request.current = null;
        setBusy(null);
      }
    }
  }
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="soft"
          loading={busy === "all"}
          disabled={busy !== null}
          onClick={() => void download("all")}
          title="Todas las ubicaciones autorizadas, sin filtros"
        >
          <Download size={16} aria-hidden />
          Excel general
        </Button>
        <Button
          variant="soft"
          loading={busy === "filtered"}
          disabled={busy !== null}
          onClick={() => void download("filtered")}
          title="Ubicación y filtros actuales; todas las páginas"
        >
          <Download size={16} aria-hidden />
          Excel con filtros
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
