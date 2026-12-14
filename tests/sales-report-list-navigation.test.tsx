// @vitest-environment happy-dom
import { act, useCallback } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SalesView } from "../src/features/reports/components/ReportViews";
import { useReportQuery } from "../src/features/reports/hooks/useReportQuery";
import { initialFilters } from "../src/features/reports/utils/reports.format";
import {
  productSalesReport,
  reportSession,
} from "./fixtures/product-sales-report";

it("muestra productos por defecto y conserva la pestaña al actualizar el informe", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const props = {
    session: reportSession,
    filters: initialFilters(),
    onPage: vi.fn(),
    onPageSizeChange: vi.fn(),
    onProductPage: vi.fn(),
    onProductPageSize: vi.fn(),
    onProductSort: vi.fn(),
    onOrder: vi.fn(),
  };
  await act(async () =>
    root.render(<SalesView {...props} data={productSalesReport()} />)
  );
  const products = host.querySelector(
    '[id$="-products"]'
  ) as HTMLElement;
  const history = host.querySelector(
    '[id$="-history"]'
  ) as HTMLElement;
  expect(products.hidden).toBe(false);
  expect(history.hidden).toBe(true);
  await act(async () =>
    host
      .querySelectorAll<HTMLButtonElement>(
        ".rp-sales-list-tabs button"
      )[1]
      .click()
  );
  expect(products.hidden).toBe(true);
  expect(history.hidden).toBe(false);
  await act(async () =>
    root.render(
      <SalesView {...props} data={productSalesReport()} busy />
    )
  );
  expect(host.querySelector('[id$="-history"]')).toBe(history);
  expect(history.hidden).toBe(false);
  expect(history.hasAttribute("inert")).toBe(true);
  await act(async () => root.unmount());
  host.remove();
});

it("mantiene el informe durante el ordenado, pero oculta datos al cambiar el alcance", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let resolve!: (value: string) => void;
  const pending = new Promise<string>((done) => {
    resolve = done;
  });
  function Harness({
    query,
    scope,
  }: {
    query: string;
    scope: string;
  }) {
    const load = useCallback(
      async () =>
        query === "initial" ? "informe original" : pending,
      [query]
    );
    const resource = useReportQuery(
      query,
      load,
      true,
      undefined,
      scope
    );
    return (
      <div>
        <span>{resource.data ?? "sin datos"}</span>
        <small>{String(resource.loading)}</small>
      </div>
    );
  }
  await act(async () =>
    root.render(<Harness query="initial" scope="same-filters" />)
  );
  const original = host.querySelector("span");
  await act(async () =>
    root.render(<Harness query="sort-amount" scope="same-filters" />)
  );
  expect(host.textContent).toBe("informe originaltrue");
  expect(host.querySelector("span")).toBe(original);
  await act(async () =>
    root.render(
      <Harness query="other-location" scope="other-filters" />
    )
  );
  expect(host.textContent).toBe("sin datostrue");
  await act(async () => resolve("nuevo informe"));
  expect(host.textContent).toBe("nuevo informefalse");
  await act(async () => root.unmount());
  host.remove();
});
