// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  productSalesReport,
  reportSession,
} from "./fixtures/product-sales-report";
import { initialFilters } from "../src/features/reports/utils/reports.format";
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
}));
import { SalesProducts } from "../src/features/reports/components/SalesProducts";

it("abre el detalle histórico, pagina sus líneas y reutiliza la apertura de pedidos", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.request.mockImplementation(async (url, schema) =>
    schema.parse({
      status: "success",
      data: productSalesReport(
        new URL(url, "https://test.invalid").searchParams
      ),
    })
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onOrder = vi.fn(),
    onPage = vi.fn();
  const filters = {
    ...initialFilters(),
    from: "2026-12-01",
    to: "2026-12-13",
  };
  await act(async () =>
    root.render(
      <SalesProducts
        data={productSalesReport()}
        session={reportSession}
        filters={filters}
        onPage={onPage}
        onPageSize={vi.fn()}
        onSort={vi.fn()}
        onOrder={onOrder}
      />
    )
  );
  const detail = Array.from(host.querySelectorAll("button")).find(
    (button) => button.textContent?.includes("Ver detalle")
  )!;
  await act(async () => detail.click());
  const dialog = host.querySelector("dialog")!;
  expect(dialog.textContent).toContain("Sin datos de costo");
  const query = new URL(
    mocks.request.mock.calls[0][0],
    "https://test.invalid"
  ).searchParams;
  expect(query.get("categoryId")).toBe("2");
  expect(query.get("productId")).toBe("11");
  const open = Array.from(dialog.querySelectorAll("button")).find(
    (button) => button.textContent?.includes("Abrir pedido")
  )!;
  await act(async () => open.click());
  expect(onOrder).toHaveBeenCalledWith(
    expect.objectContaining({
      orderId: "1513",
      locationId: "2",
      serviceType: "TABLE",
    })
  );
  await act(async () =>
    dialog
      .querySelector<HTMLButtonElement>(
        '[aria-label="Página siguiente"]'
      )!
      .click()
  );
  expect(
    new URL(
      mocks.request.mock.calls.at(-1)![0],
      "https://test.invalid"
    ).searchParams.get("detailPage")
  ).toBe("2");
  expect(onPage).not.toHaveBeenCalled();
  await act(async () =>
    Array.from(dialog.querySelectorAll("button"))
      .find((button) =>
        button.textContent?.includes("Volver al informe")
      )!
      .click()
  );
  expect(host.querySelector("dialog")).toBeNull();
  expect(host.textContent).toContain("Ventas por producto");
  await act(async () => root.unmount());
  host.remove();
});
