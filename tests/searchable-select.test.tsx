// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SelectField } from "../src/components/forms/SelectField";

it("busca sin acentos, selecciona por teclado y conserva el control propio", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host),
    change = vi.fn();
  await act(async () =>
    root.render(
      <SelectField
        label="Producto"
        value=""
        options={[
          { value: "", label: "Todos los productos" },
          { value: "1", label: "Café histórico" },
          { value: "2", label: "Pan" },
        ]}
        searchable
        onValueChange={change}
      />
    )
  );
  await act(async () =>
    host.querySelector<HTMLButtonElement>("[role=combobox]")!.click()
  );
  const input =
    host.querySelector<HTMLInputElement>("[type=search]")!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!;
    setter.call(input, "cafe");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.querySelectorAll("[role=option]")).toHaveLength(1);
  expect(host.textContent).toContain("Café histórico");
  await act(async () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    )
  );
  expect(change).toHaveBeenCalledWith("1");
  expect(host.querySelector("[role=listbox]")).toBeNull();
  await act(async () => root.unmount());
  host.remove();
});
