import { useEffect, useId } from "react";
import { useBlocker } from "react-router";

import { DiscardChangesDialog } from "../../../components/feedback/UnsavedChangesGuard";

import {
  quickSaleCustomerErrors,
  type QuickSaleCustomerValue,
} from "../utils/quick-sale-draft";

const fields = [
  {
    key: "customerName",
    label: "Nombre",
    type: "text",
    autoComplete: "name",
    maxLength: 150,
  },
  {
    key: "customerPhone",
    label: "Teléfono",
    type: "tel",
    autoComplete: "tel",
    maxLength: 30,
  },
  {
    key: "customerEmail",
    label: "Correo",
    type: "email",
    autoComplete: "email",
    maxLength: 254,
  },
] as const;

export function QuickSaleCustomerFields({
  value,
  visible,
  disabled,
  dirty,
  busy,
  onChange,
  onDiscard,
}: {
  value: QuickSaleCustomerValue;
  visible: boolean;
  disabled: boolean;
  dirty: boolean;
  busy: boolean;
  onChange: (patch: Partial<QuickSaleCustomerValue>) => void;
  onDiscard: () => void;
}) {
  const id = useId();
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
      <details
        className="quick-disclosure quick-customer-fields"
        hidden={!visible}
      >
        <summary>
          Cliente y notas
          <span>
            {" · opcional · "}
            {value.customerName?.trim() || "Cliente ocasional"}
          </span>
        </summary>

        <fieldset disabled={disabled}>
          <legend className="sr-only">
            Datos opcionales del cliente
          </legend>

          {fields.map((field) => {
            const inputId = id + "-" + field.key;
            const error = errors[field.key];

            return (
              <div key={field.key} className="quick-customer-field">
                <label htmlFor={inputId} className="sr-only">
                  {field.label}
                </label>

                <input
                  id={inputId}
                  type={field.type}
                  autoComplete={field.autoComplete}
                  placeholder={field.label}
                  maxLength={field.maxLength}
                  value={value[field.key] ?? ""}
                  disabled={disabled}
                  aria-invalid={!!error}
                  aria-describedby={
                    error ? inputId + "-error" : undefined
                  }
                  onChange={(event) =>
                    onChange({
                      [field.key]: event.target.value,
                    })
                  }
                />

                {error && <p id={inputId + "-error"}>{error}</p>}
              </div>
            );
          })}

          <div className="quick-customer-field">
            <label htmlFor={id + "-notes"} className="sr-only">
              Notas generales de la orden
            </label>

            <textarea
              id={id + "-notes"}
              rows={2}
              placeholder="Notas generales de la orden"
              maxLength={500}
              value={value.notes ?? ""}
              disabled={disabled}
              aria-invalid={!!errors.notes}
              aria-describedby={
                errors.notes ? id + "-notes-error" : undefined
              }
              onChange={(event) =>
                onChange({ notes: event.target.value })
              }
            />

            {errors.notes && (
              <p id={id + "-notes-error"}>{errors.notes}</p>
            )}
          </div>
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
