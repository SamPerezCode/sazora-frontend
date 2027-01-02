// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { SelectField } from "../src/components/forms/SelectField";
import { RecipeLines } from "../src/features/inventory/components/production/components/recipes/RecipeLines";
import type { RecipeFormModel } from "../src/features/inventory/components/production/hooks/useRecipeForm";
let dialog: HTMLDialogElement, host: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  dialog = document.createElement("dialog");
  dialog.setAttribute("open", "");
  host = document.createElement("div");
  dialog.append(host);
  document.body.append(dialog);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  dialog.remove();
  vi.restoreAllMocks();
});
const options = [
  { value: "1", label: "Azúcar refinada · MP-AZU" },
  { value: "2", label: "Margarina Astra · MP-011" },
  { value: "3", label: "Harina inactiva · MP-003", disabled: true },
];
async function open() {
  await act(async () => {
    host.querySelector<HTMLButtonElement>("[role=combobox]")!.click();
  });
  return dialog.querySelector<HTMLInputElement>("input[type=search]")!;
}
async function query(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function mount(change = vi.fn()) {
  act(() =>
    root.render(
      <form>
        <SelectField
          label="Artículo"
          searchable
          searchPlaceholder="Buscar por nombre o SKU…"
          value="2"
          options={options}
          onValueChange={change}
        />
        <button type="submit">Guardar</button>
      </form>,
    ),
  );
  return change;
}
it("shows and focuses search inside the dialog top layer, outside the scrolling form", async () => {
  mount();
  const input = await open();
  expect(input).toBeTruthy();
  expect(document.activeElement).toBe(input);
  expect(host.contains(input)).toBe(false);
  expect(input.closest("dialog")).toBe(dialog);
});
it("matches partial names ignoring accents/case and matches SKU", async () => {
  mount();
  const input = await open();
  await query(input, "  AZUCAR  ");
  expect(dialog.querySelectorAll("[role=option]")).toHaveLength(1);
  expect(dialog.querySelector("[role=option]")!.textContent).toContain(
    "Azúcar",
  );
  await query(input, "mp-011");
  expect(dialog.querySelector("[role=option]")!.textContent).toContain(
    "Margarina",
  );
});
it("selection changes the id, closes and restores focus without submitting form", async () => {
  const change = mount(),
    submit = vi.fn((e: Event) => e.preventDefault());
  host.querySelector("form")!.addEventListener("submit", submit);
  const input = await open();
  await query(input, "azucar");
  await act(async () => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(change).toHaveBeenCalledWith("1");
  expect(dialog.querySelector("[role=listbox]")).toBeNull();
  expect(document.activeElement).toBe(host.querySelector("[role=combobox]"));
  expect(submit).not.toHaveBeenCalled();
});
it("retains disabled options and empty-state, Escape closes only the picker", async () => {
  const change = mount(),
    escape = vi.fn();
  dialog.addEventListener("keydown", escape);
  const input = await open();
  await query(input, "inactiva");
  expect(
    dialog.querySelector<HTMLButtonElement>("[role=option]")!.disabled,
  ).toBe(true);
  await act(async () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(change).not.toHaveBeenCalled();
  await query(input, "sin producto");
  expect(dialog.textContent).toContain("Sin coincidencias");
  await act(async () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(
    (escape.mock.calls.at(-1)?.[0] as KeyboardEvent).defaultPrevented,
  ).toBe(true);
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector("[role=listbox]")).toBeNull();
});
it("keeps selected label when filtering and clears query on reopen", async () => {
  mount();
  const input = await open();
  await query(input, "azucar");
  expect(host.querySelector("[role=combobox]")!.textContent).toContain(
    "Margarina",
  );
  await act(async () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect((await open()).value).toBe("");
});
it("opens upward near viewport bottom and constrains popup width", async () => {
  mount();
  vi.spyOn(
    host.querySelector("[role=combobox]")!,
    "getBoundingClientRect",
  ).mockReturnValue({
    left: 20,
    right: 320,
    top: window.innerHeight - 65,
    bottom: window.innerHeight - 25,
    width: 300,
    height: 40,
    x: 20,
    y: 0,
    toJSON: () => ({}),
  });
  await open();
  const popup = dialog.querySelector<HTMLElement>(
    ".select-field-search-content",
  )!;
  expect(popup.style.position).toBe("fixed");
  expect(popup.style.bottom).toBe("71px");
  expect(popup.style.top).toBe("");
  expect(popup.style.width).toBe("300px");
});
it("a disabled control cannot open", async () => {
  act(() =>
    root.render(
      <SelectField
        label="Artículo"
        searchable
        disabled
        value=""
        options={options}
        onValueChange={() => {}}
      />,
    ),
  );
  expect(
    host.querySelector<HTMLButtonElement>("[role=combobox]")!.disabled,
  ).toBe(true);
  await open();
  expect(dialog.querySelector("input[type=search]")).toBeNull();
});
it("recipe input and output use the real searchable selector and retain duplicate exclusions", async () => {
  const update = vi.fn();
  const model = {
    form: {
      inputs: [{ key: "in", inventoryItemId: "", quantity: "1", notes: "" }],
      outputs: [
        {
          key: "out",
          inventoryItemId: "9",
          quantity: "10",
          costAllocationPercentage: "100",
          notes: "",
        },
      ],
    },
    items: [
      { id: "1", name: "Azúcar refinada", sku: "MP-AZU", isActive: true },
      { id: "2", name: "Harina", sku: "MP-HAR", isActive: true },
      { id: "9", name: "Producto elegido", sku: "PT-009", isActive: true },
    ],
    allLines: [{ inventoryItemId: "9" }],
    itemFor: () => undefined,
    balanceFor: () => undefined,
    balances: { pending: false, error: null },
    distribution: "100",
    updateLine: update,
    addLine: vi.fn(),
    removeLine: vi.fn(),
  } as unknown as RecipeFormModel;
  act(() =>
    root.render(<RecipeLines model={model} currency="COP" locationId="2" />),
  );
  expect(host.querySelectorAll("[role=combobox]")).toHaveLength(2);
  const input = await open();
  expect(dialog.querySelectorAll("[role=option]")).toHaveLength(2);
  await query(input, "mp-azu");
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>("[role=option]")!.click(),
  );
  expect(update).toHaveBeenCalledWith("inputs", "in", { inventoryItemId: "1" });
});
