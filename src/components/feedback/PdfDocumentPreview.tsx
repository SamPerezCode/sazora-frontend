import { useEffect, useId, useState } from "react";
import { Download, ExternalLink, FileText } from "lucide-react";

import { ApiError } from "../../lib/http/client";
import { BottomSheet } from "../layout/BottomSheet";
import { Button } from "../ui/Button";
import type { ReactNode } from "react";

type PaperWidth = 58 | 80;

interface PdfDocumentPreviewProps {
  title: string;
  description: string;
  filenamePrefix: string;
  initialPaperWidth?: PaperWidth;
  renderPrintAction?: (
    paperWidth: PaperWidth,
    ready: boolean
  ) => ReactNode;
  load: (
    paperWidth: PaperWidth,
    signal: AbortSignal
  ) => Promise<Blob>;
  onClose: () => void;
}

interface Snapshot {
  key: string;
  url: string | null;
  error: string;
}

export function PdfDocumentPreview({
  title,
  description,
  filenamePrefix,
  load,
  onClose,
  renderPrintAction,
  initialPaperWidth = 80,
}: PdfDocumentPreviewProps) {
  const id = useId();
  const [paperWidth, setPaperWidth] =
    useState<PaperWidth>(initialPaperWidth);
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  const requestKey = `${paperWidth}:${attempt}`;

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;

    void load(paperWidth, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;

        objectUrl = URL.createObjectURL(blob);

        setSnapshot({
          key: requestKey,
          url: objectUrl,
          error: "",
        });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;

        setSnapshot({
          key: requestKey,
          url: null,
          error:
            cause instanceof ApiError
              ? cause.message
              : "No pudimos obtener el documento. Intenta nuevamente.",
        });
      });

    return () => {
      controller.abort();

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [load, paperWidth, requestKey]);

  const current = snapshot?.key === requestKey ? snapshot : null;

  const loading = current === null;
  const url = current?.url ?? null;

  return (
    <BottomSheet
      id={id}
      open
      variant="modal"
      title={title}
      titleIcon={
        <FileText
          size={20}
          aria-hidden="true"
          className="mr-2 shrink-0 text-accent"
        />
      }
      onClose={onClose}
      className="!w-[calc(100%_-_1rem)] !max-w-5xl"
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">{description}</p>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Ancho del papel"
            className="flex items-center gap-2"
          >
            <span className="mr-1 text-sm text-muted">Papel</span>

            {([58, 80] as const).map((width) => (
              <Button
                key={width}
                size="sm"
                variant={paperWidth === width ? "soft" : "secondary"}
                aria-pressed={paperWidth === width}
                disabled={loading}
                onClick={() => setPaperWidth(width)}
              >
                {width} mm
              </Button>
            ))}
          </div>

          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold text-heading underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
            >
              <ExternalLink size={16} aria-hidden="true" />
              Abrir PDF
            </a>
          )}
        </div>

        <div
          aria-busy={loading}
          className="overflow-hidden rounded-xl border border-outline bg-secondary"
        >
          {loading && (
            <div
              role="status"
              className="flex min-h-64 items-center justify-center p-6 text-sm text-muted"
            >
              Preparando documento…
            </div>
          )}

          {current?.error && (
            <div className="space-y-4 p-6">
              <p role="alert" className="text-sm text-danger">
                {current.error}
              </p>

              <Button
                size="sm"
                variant="secondary"
                onClick={() => setAttempt((value) => value + 1)}
              >
                Reintentar documento
              </Button>
            </div>
          )}

          {url && (
            <object
              key={url}
              data={url}
              type="application/pdf"
              aria-label={`${title}, papel de ${paperWidth} mm`}
              className="block h-[55dvh] min-h-64 w-full bg-surface sm:h-[60dvh]"
            >
              <p className="p-6 text-sm text-muted">
                Este navegador no permite mostrar el PDF aquí. Usa
                “Abrir PDF” o “Descargar PDF”.
              </p>
            </object>
          )}
        </div>

        {url && (
          <p className="text-xs text-muted">
            Si la vista previa aparece vacía, usa “Abrir PDF” o
            descarga el documento.
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-outline pt-4">
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>

          {url && (
            <a
              href={url}
              download={`${filenamePrefix}-${paperWidth}mm.pdf`}
              className="ui-button"
              data-variant="primary"
              data-size="md"
            >
              <Download size={18} aria-hidden="true" />
              Descargar PDF
            </a>
          )}

          {renderPrintAction?.(paperWidth, !loading && !!url)}
        </div>
      </div>
    </BottomSheet>
  );
}
