// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EmployeeForm } from "../src/features/employees/components/EmployeeForm";
import {
  employeePermissions,
  employeeUpdateSchema,
  type Employee,
} from "../src/features/employees/schemas/employee.schema";
const employee: Employee = {
  userId: "2",
  membershipId: "2",
  businessId: "1",
  fullName: "Administrador Ficticio",
  email: "admin@example.test",
  roles: ["ADMIN"],
  isActive: true,
  membershipIsActive: true,
  lastLoginAt: null,
  createdAt: "2027-01-01T00:00:00Z",
  updatedAt: "2027-01-01T00:00:00Z",
};
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
function render(save = vi.fn().mockResolvedValue(undefined)) {
  act(() =>
    root.render(
      <EmployeeForm
        editor={{ kind: "edit", employee }}
        busy={false}
        onSave={save}
        onCancel={() => {}}
      />,
    ),
  );
  return save;
}
async function input(name: string, value: string) {
  const el = host.querySelector<HTMLInputElement>(
    'input[name="' + name + '"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}
it("enables identity editing for another admin and self", () => {
  expect(employeePermissions(employee, "1").edit).toBe(true);
  expect(employeePermissions(employee, "2").edit).toBe(true);
});
it("editing shows optional empty password fields", () => {
  render();
  const fields = host.querySelectorAll<HTMLInputElement>(
    'input[type="password"]',
  );
  expect(fields).toHaveLength(2);
  for (const field of fields) {
    expect(field.value).toBe("");
    expect(field.required).toBe(false);
  }
  expect(host.textContent).toContain("Nueva contraseña (opcional)");
});
it("name-only changes send no password or confirmation", async () => {
  const save = render();
  await input("fullName", "Nombre Actualizado");
  await submit();
  expect(save).toHaveBeenCalledWith({
    kind: "edit",
    membershipId: "2",
    input: { fullName: "Nombre Actualizado" },
  });
});
it("matching optional passwords can be submitted without identity changes", async () => {
  const save = render();
  await input("password", "Fictional-new-password");
  await input("passwordConfirmation", "Fictional-new-password");
  await submit();
  expect(save).toHaveBeenCalledWith({
    kind: "edit",
    membershipId: "2",
    input: {
      password: "Fictional-new-password",
      passwordConfirmation: "Fictional-new-password",
    },
  });
});
it("mismatch is shown and does not reach API", async () => {
  const save = render();
  await input("password", "Fictional-new-password");
  await input("passwordConfirmation", "Different-fictional-password");
  await submit();
  expect(save).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Las contraseñas no coinciden.");
});
it("schema rejects short, excessive byte and confirmation-only updates", () => {
  for (const data of [
    { password: "short", passwordConfirmation: "short" },
    { password: "á".repeat(37), passwordConfirmation: "á".repeat(37) },
    { passwordConfirmation: "Fictional-password" },
    {},
  ])
    expect(employeeUpdateSchema.safeParse(data).success).toBe(false);
});
