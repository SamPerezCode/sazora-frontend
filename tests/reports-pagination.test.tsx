// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { AuthSession } from "../src/features/auth/types/auth.types";
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
}));
// Conservamos el paginador real; el selector nativo facilita cambiar su valor en DOM.
vi.mock("../src/components/forms/SelectField", () => ({
  SelectField: ({
    label,
    value,
    options,
    onValueChange,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onValueChange: (value: string) => void;
  }) => (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
import {
  DataTable,
  Pager,
  Ranking,
  ReportList,
} from "../src/features/reports/components/ReportUI";
import {
  getSalesReport,
  getCancellationReport,
} from "../src/features/reports/services/reports.service";
import { initialFilters } from "../src/features/reports/utils/reports.format";

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mocks.request.mockReset().mockResolvedValue({
    data: {
      business: { id: "1" },
      scope: { type: "LOCATION", location: { id: "2" } },
      period: { from: "2026-12-01", to: "2026-12-13" },
      analysis: {
        filters: {
          categoryId: null,
          productId: null,
          productSort: "QUANTITY",
        },
      },
    },
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
async function render(node: ReactNode) {
  await act(async () => root.render(node));
}
async function click(label: string) {
  await act(async () => {
    (
      container.querySelector(
        `[aria-label="${label}"]`
      ) as HTMLButtonElement
    ).click();
  });
}
async function size(value: string) {
  await act(async () => {
    const select = container.querySelector("select")!;
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const rows = Array.from({ length: 45 }, (_, index) => (
  <tr key={index}>
    <td>Registro {index + 1}</td>
  </tr>
));

describe("Paginador compartido en informes", () => {
  it("pagina tablas locales, muestra el rango y reinicia la página al cambiar el tamaño", async () => {
    await render(
      <DataTable headers={["Registro"]}>{rows}</DataTable>
    );
    expect(container.querySelectorAll("tbody tr")).toHaveLength(20);
    expect(container.textContent).toContain("1–20 de 45 registros");
    await click("Ir a la página 2");
    expect(container.querySelector("tbody tr")?.textContent).toBe(
      "Registro 21"
    );
    await size("10");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(10);
    expect(container.querySelector("tbody tr")?.textContent).toBe(
      "Registro 1"
    );
    await click("Ir a la página 5");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(5);
    expect(
      (
        container.querySelector(
          '[aria-label="Página siguiente"]'
        ) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    await size("50");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(45);
  });
  it("aplica el mismo control a listas y rankings, manteniendo la escala del ranking completo", async () => {
    await render(
      <ReportList>
        {Array.from({ length: 25 }, (_, i) => (
          <li key={i}>Orden {i + 1}</li>
        ))}
      </ReportList>
    );
    expect(container.querySelectorAll("li")).toHaveLength(20);
    await click("Página siguiente");
    expect(container.querySelectorAll("li")).toHaveLength(5);
    await render(
      <Ranking
        items={Array.from({ length: 25 }, (_, i) => ({
          id: String(i),
          label: "Producto " + i,
          value: 25 - i,
          display: String(25 - i),
          help: "Detalle",
        }))}
      />
    );
    await click("Página siguiente");
    expect(container.querySelectorAll("li")).toHaveLength(5);
    expect(
      (container.querySelector(".rp-track span") as HTMLElement).style
        .width
    ).toBe("20%");
  });
  it("no pagina por segunda vez las filas ya paginadas por el servidor", async () => {
    const onPage = vi.fn(),
      onSize = vi.fn();
    await render(
      <>
        <DataTable headers={["Registro"]} paginate={false}>
          {rows.slice(0, 10)}
        </DataTable>
        <Pager
          pagination={{
            page: 2,
            pageSize: 10,
            total: 45,
            totalPages: 5,
          }}
          itemLabel="órdenes"
          onPage={onPage}
          onPageSizeChange={onSize}
        />
      </>
    );
    expect(container.querySelectorAll(".pagination")).toHaveLength(1);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(10);
    expect(container.textContent).toContain("11–20 de 45 órdenes");
    await click("Ir a la página 4");
    expect(onPage).toHaveBeenCalledWith(4);
    await size("50");
    expect(onSize).toHaveBeenCalledWith(50);
  });
  it("mantiene el comportamiento compartido para diez registros o menos", async () => {
    await render(
      <DataTable headers={["Registro"]}>
        {rows.slice(0, 10)}
      </DataTable>
    );
    expect(container.querySelector(".pagination")).toBeNull();
    expect(container.querySelectorAll("tbody tr")).toHaveLength(10);
  });
  it.each([getSalesReport, getCancellationReport])(
    "envía página y tamaño al backend conservando los filtros",
    async (getReport) => {
      const session = {
        accessToken: "session",
        business: { id: "1" },
        authorization: {
          roles: ["ADMIN"],
          permissions: ["sales.reports.read"],
          locationAccess: {
            hasGlobalAccess: true,
            defaultLocationId: null,
            locations: [],
          },
        },
      } as AuthSession;
      const filters = {
        ...initialFilters("America/Bogota"),
        from: "2026-12-01",
        to: "2026-12-13",
        serviceType: "TAKEAWAY" as const,
      };
      const signal = new AbortController().signal;
      await getReport(session, "2", filters, 3, signal, 50);
      const [path, , options] = mocks.request.mock.calls[0];
      const query = new URL(String(path), "https://example.test")
        .searchParams;
      expect(query.get("page")).toBe("3");
      expect(query.get("pageSize")).toBe("50");
      expect(query.get("locationId")).toBe("2");
      expect(query.get("serviceType")).toBe("TAKEAWAY");
      expect(query.get("from")).toBe("2026-12-01");
      expect(options.accessToken).toBe("session");
      expect(options.signal).toBe(signal);
    }
  );
});
