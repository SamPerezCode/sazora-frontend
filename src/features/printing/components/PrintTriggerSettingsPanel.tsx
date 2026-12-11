import { useCallback } from "react";
import { Printer } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Alert } from "../../../components/feedback/Alert";
import { UnsavedChangesGuard } from "../../../components/feedback/UnsavedChangesGuard";
import { Checkbox } from "../../../components/forms/Checkbox";
import { SelectField } from "../../../components/forms/SelectField";
import { Button } from "../../../components/ui/Button";

import { useAdminForm } from "../../../hooks/useAdminForm";
import { hasPermission } from "../../auth/utils/permissions";
import { useCashResource } from "../../cash/hooks/useCashResource";

import {
  getPrintTriggerSettings,
  savePrintTriggerSettings,
  type PrintSettingsInput,
} from "../services/print-trigger.service";

interface Props {
  locationId: string;
}

export function PrintTriggerSettingsPanel({ locationId }: Props) {
  const { session } = useAppShell();

  if (!hasPermission(session, "print.jobs.read")) {
    return (
      <section className="configuration-card p-5">
        <p className="text-sm text-muted">
          Necesitas el permiso print.jobs.read para consultar la
          impresión automática.
        </p>
      </section>
    );
  }

  return (
    <SettingsResource
      key={JSON.stringify([
        session.business.id,
        session.membership.id,
        session.accessToken,
        locationId,
      ])}
      locationId={locationId}
    />
  );
}

function SettingsResource({ locationId }: Props) {
  const { session } = useAppShell();

  const load = useCallback(
    (signal: AbortSignal) =>
      getPrintTriggerSettings(session, locationId, signal),
    [session, locationId]
  );

  const resource = useCashResource(load, {
    keepPreviousData: true,
    scopeKey: JSON.stringify([
      session.business.id,
      session.membership.id,
      session.accessToken,
      locationId,
    ]),
  });

  return (
    <section className="configuration-card space-y-4 p-5">
      <header className="space-y-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-heading">
          <Printer size={20} aria-hidden="true" />
          Impresión automática
        </h2>

        <p className="text-sm text-muted">
          Configura los documentos de esta sede. Guardar estas
          opciones no imprime.
        </p>
      </header>

      {!resource.data && resource.loading && (
        <p role="status" className="text-sm text-muted">
          Consultando configuración de impresión…
        </p>
      )}

      {resource.error && (
        <Alert>
          <p>{resource.error}</p>
          <Button
            size="sm"
            variant="secondary"
            className="mt-3"
            disabled={resource.loading}
            onClick={resource.reload}
          >
            Reintentar consulta
          </Button>
        </Alert>
      )}

      {resource.data && (
        <SettingsEditor
          key={JSON.stringify(resource.data)}
          initial={{
            locationId: resource.data.locationId,
            kitchenAutoPrintEnabled:
              resource.data.kitchenAutoPrintEnabled,
            saleReceiptAutoPrintEnabled:
              resource.data.saleReceiptAutoPrintEnabled,
            kitchenPaperWidth: resource.data.kitchenPaperWidth,
            saleReceiptPaperWidth:
              resource.data.saleReceiptPaperWidth,
          }}
          reload={resource.reload}
          refreshing={resource.loading}
        />
      )}
    </section>
  );
}

function SettingsEditor({
  initial,
  reload,
  refreshing,
}: {
  initial: PrintSettingsInput;
  reload: () => void;
  refreshing: boolean;
}) {
  const { session } = useAppShell();
  const form = useAdminForm(initial);

  const canManage = hasPermission(session, "print.settings.manage");

  const disabled =
    !canManage || form.busy || form.uncertain || refreshing;

  const paperOptions = [
    { value: "58", label: "58 mm" },
    { value: "80", label: "80 mm" },
  ];

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();

        if (disabled || !form.dirty) return;

        void form.save(async (draft, signal) => {
          const saved = await savePrintTriggerSettings(
            session,
            draft,
            signal
          );

          return {
            locationId: saved.locationId,
            kitchenAutoPrintEnabled: saved.kitchenAutoPrintEnabled,
            saleReceiptAutoPrintEnabled:
              saved.saleReceiptAutoPrintEnabled,
            kitchenPaperWidth: saved.kitchenPaperWidth,
            saleReceiptPaperWidth: saved.saleReceiptPaperWidth,
          };
        });
      }}
    >
      <UnsavedChangesGuard dirty={form.dirty} busy={form.busy} />

      <div className="grid gap-4 md:grid-cols-2">
        <Checkbox
          label="Imprimir comandas automáticamente"
          checked={form.draft.kitchenAutoPrintEnabled}
          disabled={disabled}
          onChange={(event) =>
            form.change({
              kitchenAutoPrintEnabled: event.target.checked,
            })
          }
        />

        <Checkbox
          label="Imprimir comprobantes al finalizar la venta"
          checked={form.draft.saleReceiptAutoPrintEnabled}
          disabled={disabled}
          onChange={(event) =>
            form.change({
              saleReceiptAutoPrintEnabled: event.target.checked,
            })
          }
        />

        <SelectField
          label="Ancho de comandas"
          value={String(form.draft.kitchenPaperWidth)}
          options={paperOptions}
          disabled={disabled}
          onValueChange={(value) =>
            form.change({
              kitchenPaperWidth: value === "58" ? 58 : 80,
            })
          }
        />

        <SelectField
          label="Ancho de comprobantes"
          value={String(form.draft.saleReceiptPaperWidth)}
          options={paperOptions}
          disabled={disabled}
          onValueChange={(value) =>
            form.change({
              saleReceiptPaperWidth: value === "58" ? 58 : 80,
            })
          }
        />
      </div>

      <p className="text-sm text-muted">
        Las impresoras y sus asignaciones se administran desde el
        flujo existente del agente Windows.
      </p>

      {!canManage && (
        <p className="text-sm text-muted">
          Solo lectura. Para guardar necesitas print.settings.manage.
        </p>
      )}

      {form.message && (
        <p
          role={form.success ? "status" : "alert"}
          className={
            form.success
              ? "text-sm text-heading"
              : "text-sm text-danger"
          }
        >
          {form.message}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {form.uncertain ? (
          <Button
            variant="secondary"
            disabled={refreshing}
            onClick={reload}
          >
            Consultar configuración guardada
          </Button>
        ) : (
          <>
            <Button
              variant="secondary"
              disabled={disabled || !form.dirty}
              onClick={form.reset}
            >
              Descartar cambios
            </Button>

            <Button
              type="submit"
              loading={form.busy}
              loadingText="Guardando…"
              disabled={disabled || !form.dirty}
            >
              Guardar impresión
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
