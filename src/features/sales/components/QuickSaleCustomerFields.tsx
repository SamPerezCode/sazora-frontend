import { useEffect } from "react";
import { useBlocker } from "react-router";

import { TextField } from "../../../components/forms/TextField";
import { TextAreaField } from "../../../components/forms/TextAreaField";
import { DiscardChangesDialog } from "../../../components/feedback/UnsavedChangesGuard";

import {
  quickSaleCustomerErrors,
  type QuickSaleCustomerValue,
} from "../utils/quick-sale-draft";

export function QuickSaleCustomerFields({
  value,
  disabled,
  dirty,
  busy,
  onChange,
  onDiscard,
}: {
  value: QuickSaleCustomerValue;
  disabled: boolean;
  dirty: boolean;
  busy: boolean;
  onChange: (patch: Partial<QuickSaleCustomerValue>) => void;
  onDiscard: () => void;
}) {
  const errors = quickSaleCustomerErrors(value);

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname
  );

  useEffect(() => {
    if (!dirty) return;

    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", warn);

    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <>
      <details className="quick-disclosure quick-customer-fields">
        <summary>
          Cliente y notas ·{" "}
          {value.customerName?.trim() || "Cliente ocasional"}
        </summary>

        <fieldset disabled={disabled}>
          <legend className="sr-only">
            Cliente y notas opcionales
          </legend>

          <p className="sales-price-note">
            Opcional. Estos datos se enviarán al crear la orden.
          </p>

          <TextField
            label="Nombre del cliente"
            autoComplete="name"
            maxLength={150}
            value={value.customerName ?? ""}
            error={errors.customerName}
            disabled={disabled}
            onChange={(event) =>
              onChange({ customerName: event.target.value })
            }
          />

          <TextField
            label="Teléfono"
            type="tel"
            autoComplete="tel"
            maxLength={30}
            value={value.customerPhone ?? ""}
            error={errors.customerPhone}
            disabled={disabled}
            onChange={(event) =>
              onChange({ customerPhone: event.target.value })
            }
          />

          <TextField
            label="Correo electrónico"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={value.customerEmail ?? ""}
            error={errors.customerEmail}
            disabled={disabled}
            onChange={(event) =>
              onChange({ customerEmail: event.target.value })
            }
          />

          <TextAreaField
            label="Notas generales"
            rows={3}
            maxLength={500}
            value={value.notes ?? ""}
            error={errors.notes}
            disabled={disabled}
            onChange={(event) =>
              onChange({ notes: event.target.value })
            }
          />

          <small>{value.notes?.length ?? 0}/500 caracteres</small>
        </fieldset>
      </details>

      {blocker.state === "blocked" && (
        <DiscardChangesDialog
          busy={busy}
          onCancel={() => blocker.reset()}
          onDiscard={() => {
            onDiscard();
            blocker.proceed();
          }}
        />
      )}
    </>
  );
}
