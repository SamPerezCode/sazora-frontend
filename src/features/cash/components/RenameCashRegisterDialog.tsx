import { useState } from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import { TextField } from "../../../components/forms/TextField";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { Button } from "../../../components/ui/Button";
import { hasPermission } from "../../auth/utils/permissions";
import { useCashMutation } from "../hooks/useCashMutation";
import { renameRegisterInput } from "../schemas/cash.schema";
import type { CashRegister } from "../schemas/cash.schema";
import { renameRegister } from "../services/cash.service";

export function RenameCashRegisterDialog({
  register,
  close,
  saved,
}: {
  register: CashRegister;
  close: () => void;
  saved: (message: string) => void;
}) {
  const { session } = useAppShell();
  const [name, setName] = useState(register.name);
  const mutation = useCashMutation();
  const parsed = renameRegisterInput.safeParse({ name });
  const blocked =
    mutation.busy ||
    mutation.uncertain ||
    !hasPermission(session, "locations.manage");
  return (
    <BottomSheet
      id="rename-cash-register"
      open
      variant="modal"
      className="cash-dialog cash-action-dialog"
      title="Editar nombre de caja"
      busy={mutation.busy}
      onClose={close}
    >
      <p className="cash-dialog-subtitle">
        {register.code} · {register.location.name}
      </p>
      <form
        className="cash-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (blocked || !parsed.success || parsed.data.name === register.name)
            return;
          void mutation.run(
            (signal) =>
              renameRegister(register.id, parsed.data, session, signal),
            (row) => saved("Nombre de caja actualizado: " + row.name),
          );
        }}
      >
        {mutation.error && (
          <p role="alert" className="cash-negative">
            {mutation.error}
          </p>
        )}
        <TextField
          label="Nombre"
          value={name}
          required
          maxLength={120}
          disabled={blocked}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="cash-actions">
          <Button variant="secondary" disabled={mutation.busy} onClick={close}>
            Cancelar
          </Button>
          <Button
            type="submit"
            loading={mutation.busy}
            disabled={
              blocked || !parsed.success || parsed.data.name === register.name
            }
          >
            Guardar cambios
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
