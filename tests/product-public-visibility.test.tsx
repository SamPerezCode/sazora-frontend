// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
}));
vi.mock("../src/features/products/components/ProductTaxFields", () => ({
  ProductTaxFields: () => null,
}));
vi.mock("../src/features/products/components/ProductImageField", () => ({
  ProductImageField: () => null,
}));
vi.mock("../src/features/products/components/ComboComponentsEditor", () => ({
  ComboComponentsEditor: () => null,
}));
vi.mock("../src/components/forms/SelectField", () => ({
  SelectField: ({
    label,
    value,
    options,
    onValueChange,
    disabled,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onValueChange: (v: string) => void;
    disabled: boolean;
  }) => (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onValueChange(e.target.value)}
      >
        <option value="">Seleccionar</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));
import { ProductForm } from "../src/features/products/components/ProductForm";
import { saveProduct } from "../src/features/products/services/product.service";
import { productDetailSchema } from "../src/features/products/schemas/product.schema";
import type {
  CatalogDetail,
  ProductEditInput,
} from "../src/features/products/schemas/product-action.schema";
import type { Category } from "../src/features/categories/schemas/category.schema";
import type { PreparationArea } from "../src/features/preparation-areas/schemas/preparation-area.schema";
import type { Product } from "../src/features/products/schemas/product.schema";
let host: HTMLDivElement, root: Root;
const saved = vi.fn();
const categories = [
  { id: "1", name: "Panadería", isActive: true },
] as Category[];
const areas = [{ id: "1", name: "Barra", isActive: true }] as PreparationArea[];
const original = {
  id: "7",
  businessId: "1",
  name: "Pan",
  sku: null,
  description: null,
  currentPrice: "3000.00",
  categoryId: "1",
  preparationAreaId: "1",
  taxClassId: null,
  priceIncludesTax: true,
  fulfillmentMode: "READY_TO_SERVE",
  imageUrl: null,
  isActive: true,
  isPubliclyVisible: false,
} satisfies CatalogDetail;
const body = {
  name: "Pan",
  sku: null,
  description: null,
  currentPrice: "3000",
  categoryId: "1",
  preparationAreaId: "1",
  taxClassId: null,
  priceIncludesTax: true,
  fulfillmentMode: "READY_TO_SERVE",
  isPubliclyVisible: false,
} satisfies ProductEditInput;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.request.mockResolvedValue({ status: "success" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
async function render(node: ReactNode) {
  await act(async () => root.render(node));
}
async function fill(selector: string, value: string) {
  const e = host.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
  expect(e).toBeTruthy();
  const proto =
    e.tagName === "SELECT"
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(e, value);
    e.dispatchEvent(
      new Event(e.tagName === "SELECT" ? "change" : "input", { bubbles: true }),
    );
  });
}
async function submit() {
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}
const props = {
  products: [] as Product[],
  categories,
  areas,
  busy: false,
  onSave: saved,
  onCancel: () => {},
};
it("new products start visible; the creation switch can save an internal-only product", async () => {
  await render(<ProductForm {...props} />);
  const toggle = host.querySelector<HTMLInputElement>('input[role="switch"]')!;
  expect(toggle.checked).toBe(true);
  await fill('input[placeholder="Ej. Croissant de mantequilla"]', "Pan");
  await fill('input[placeholder="Ej. 4500.00"]', "3000");
  await fill('select[aria-label="Categoría"]', "1");
  await fill('select[aria-label="Área de preparación"]', "1");
  await act(async () => toggle.click());
  expect(toggle.checked).toBe(false);
  expect(host.textContent).toContain("Oculto en el menú público.");
  await submit();
  expect(saved).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "create",
      input: expect.objectContaining({ isPubliclyVisible: false }),
    }),
  );
});
it.each([false, true])(
  "editing a hidden product or combo (%s) can enable visibility without changing other fields",
  async (isCombo) => {
    const components = [
      { productId: "2", productName: "A", quantity: 1 },
      { productId: "3", productName: "B", quantity: 1 },
    ];
    const products = [
      { id: "2", canBeComboComponent: true },
      { id: "3", canBeComboComponent: true },
    ] as Product[];
    await render(
      <ProductForm
        {...props}
        products={products}
        isCombo={isCombo}
        original={{ ...original, ...(isCombo ? { components } : {}) }}
      />,
    );
    const toggle = host.querySelector<HTMLInputElement>(
      'input[role="switch"]',
    )!;
    expect(toggle.checked).toBe(false);
    await act(async () => toggle.click());
    await submit();
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "edit",
        id: "7",
        isCombo,
        input: { isPubliclyVisible: true },
      }),
    );
  },
);
it("editing another field on a hidden product preserves its visibility", async () => {
  await render(<ProductForm {...props} original={original} />);
  await fill('input[placeholder="Ej. Croissant de mantequilla"]', "Pan nuevo");
  await submit();
  expect(saved).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "edit", input: { name: "Pan nuevo" } }),
  );
});
it("busy forms disable visibility changes", async () => {
  await render(<ProductForm {...props} original={original} busy />);
  const toggle = host.querySelector<HTMLInputElement>('input[role="switch"]')!;
  expect(toggle.disabled).toBe(true);
  await act(async () => toggle.click());
  expect(toggle.checked).toBe(false);
  expect(saved).not.toHaveBeenCalled();
});
it("JSON create and partial updates preserve false, and combo multipart serializes it as false", async () => {
  await saveProduct(
    { kind: "create", isCombo: false, input: body },
    "token",
    new AbortController().signal,
  );
  expect(mocks.request.mock.calls[0][2].body.isPubliclyVisible).toBe(false);
  await saveProduct(
    {
      kind: "edit",
      id: "7",
      isCombo: false,
      input: { isPubliclyVisible: false },
    },
    "token",
    new AbortController().signal,
  );
  expect(mocks.request.mock.calls[1][2].body).toEqual({
    isPubliclyVisible: false,
  });
  await saveProduct(
    {
      kind: "create",
      isCombo: true,
      input: body,
      components: [
        { productId: "2", quantity: 1 },
        { productId: "3", quantity: 1 },
      ],
    },
    "token",
    new AbortController().signal,
  );
  expect(
    (mocks.request.mock.calls[2][2].body as FormData).get("isPubliclyVisible"),
  ).toBe("false");
});
it("detail parsing keeps explicit visibility and supports older responses", () => {
  expect(productDetailSchema.parse(original).isPubliclyVisible).toBe(false);
  expect(
    productDetailSchema.parse({ ...original, isPubliclyVisible: undefined })
      .isPubliclyVisible,
  ).toBe(true);
});
