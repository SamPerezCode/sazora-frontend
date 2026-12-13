// @vitest-environment happy-dom
import { act, type Context } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import {
  beforeEach,
  afterEach,
  describe,
  it,
  expect,
  vi,
} from "vitest";
import type { AppShellContext } from "../src/app/layout/shell-context";

const mocks = vi.hoisted(() => ({
  context: null as unknown,
  provider: null as unknown as Context<AppShellContext>,
  locations: vi.fn(),
  equipment: vi.fn(),
  destinations: vi.fn(),
  pair: vi.fn(),
  copy: vi.fn(),
}));
vi.mock("../src/app/layout/shell-context", async () => {
  const { createContext, useContext } = await import("react");
  mocks.provider = createContext(null as unknown as AppShellContext);
  return { useAppShell: () => useContext(mocks.provider) };
});
vi.mock(
  "../src/features/printing/services/printing-equipment.service",
  async (original) => ({
    ...(await original<object>()),
    getPrintingEquipmentLocations: mocks.locations,
    getPrintingEquipment: mocks.equipment,
    createAgentPairing: mocks.pair,
    copyAgentField: mocks.copy,
  })
);
vi.mock(
  "../src/features/printing/services/printing-destination-bindings.service",
  async (original) => ({
    ...(await original<object>()),
    getPrintingDestinations: mocks.destinations,
  })
);
import { ConfigurationPage } from "../src/features/business/pages/ConfigurationPage";
import { InventoryWorkspaceHeader } from "../src/features/inventory/components/InventoryWorkspaceHeader";

const location = {
  id: "2",
  name: "Sede Centro",
  code: "CENTRO",
  locationType: "POINT_OF_SALE" as const,
  isActive: true,
  isSalesLocation: true,
};
let root: Root;
let container: HTMLDivElement;
let context: AppShellContext;
let showModal: ReturnType<typeof vi.spyOn>;
let close: ReturnType<typeof vi.spyOn>;
function screen() {
  return (
    <mocks.provider.Provider value={context}>
      <MemoryRouter
        initialEntries={["/configuracion?section=printing-equipment"]}
      >
        <ConfigurationPage />
      </MemoryRouter>
    </mocks.provider.Provider>
  );
}
async function render() {
  await act(async () => {
    root.render(screen());
  });
}
function button(label: string) {
  const found = Array.from(container.querySelectorAll("button")).find(
    (element) => element.textContent?.trim() === label
  );
  if (!found) throw new Error("No se encontró botón: " + label);
  return found;
}
async function generate() {
  await act(async () => button("Conectar un computador").click());
  const field = container.querySelector(
    'input[placeholder="Ej. Caja principal o Computador Barra"]'
  ) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(field, "Caja principal");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      )
  );
  expect(container.textContent).toContain(
    "Código temporal disponible"
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T21:00:00Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  context = {
    session: {
      user: { id: "8", fullName: "Usuario de prueba" },
      business: { id: "1", name: "Negocio" },
      membership: { id: "3" },
      accessToken: "token-inicial",
      authorization: {
        roles: ["ADMIN"],
        permissions: [
          "print.agents.manage",
          "print.settings.manage",
          "locations.read",
          "inventory.assets.read",
          "inventory.items.read",
          "inventory.balances.read",
          "inventory.reports.read",
          "inventory.movements.read",
          "inventory.purchases.read",
          "inventory.reconciliation.read",
          "production.orders.read",
        ],
        locationAccess: {
          hasGlobalAccess: true,
          defaultLocationId: "2",
          locations: [location],
        },
      },
    },
    settings: {
      data: { timezone: "America/Bogota", currencyCode: "COP" },
    },
  } as AppShellContext;
  mocks.context = context;
  mocks.locations.mockResolvedValue([location]);
  mocks.equipment.mockResolvedValue([]);
  mocks.destinations.mockResolvedValue({
    businessId: "1",
    locationId: "2",
    agents: [],
    printers: [],
    bindings: [],
    destinations: [],
  });
  mocks.copy.mockResolvedValue(undefined);
  mocks.pair.mockResolvedValue({
    pairingId: "00000000-0000-4000-8000-000000000003",
    enrollmentCode: "temporary-code-only-in-memory",
    expiresAt: "2026-12-12T21:10:00Z",
    expiresInSeconds: 600,
  });
  showModal = vi
    .spyOn(HTMLDialogElement.prototype, "showModal")
    .mockImplementation(function (this: HTMLDialogElement) {
      this.open = true;
    });
  close = vi
    .spyOn(HTMLDialogElement.prototype, "close")
    .mockImplementation(function (this: HTMLDialogElement) {
      this.open = false;
    });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("estabilidad del emparejamiento de computadores", () => {
  it("mantiene una sola sección y un solo registro al abrir, cerrar, actualizar y volver a la ventana repetidamente", async () => {
    mocks.equipment.mockResolvedValue([
      {
        id: "00000000-0000-4000-8000-000000000001",
        businessId: "1",
        locationId: "2",
        installationId: "00000000-0000-4000-8000-000000000002",
        name: "Caja Windows - Centro",
        revokedAt: null,
        lastSeenAt: "2026-12-12T20:00:00Z",
        createdAt: "2026-12-12T19:00:00Z",
      },
    ]);
    const expectSingleList = () => {
      expect(
        container.querySelectorAll("[data-print-equipment-list]")
      ).toHaveLength(1);
      expect(
        Array.from(container.querySelectorAll("h3")).filter(
          (node) => node.textContent === "Equipos registrados"
        )
      ).toHaveLength(1);
      expect(
        container.querySelectorAll(
          'ul[aria-label="Equipos registrados en la sede"]'
        )
      ).toHaveLength(1);
      expect(
        container.querySelectorAll(
          'ul[aria-label="Equipos registrados en la sede"] > li'
        )
      ).toHaveLength(1);
    };
    await render();
    expectSingleList();
    for (let index = 0; index < 6; index++) {
      await generate();
      expectSingleList();
      context = {
        ...context,
        session: {
          ...context.session,
          accessToken: `renovado-${index}`,
          authorization: { ...context.session.authorization },
        },
      };
      await render();
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
        vi.advanceTimersByTime(1000);
      });
      expectSingleList();
      await act(async () => button("Cerrar").click());
      expectSingleList();
      await act(async () => button("Actualizar").click());
      expectSingleList();
    }
    expect(mocks.pair).toHaveBeenCalledTimes(6);
  });

  it("conserva el modal y el código al regresar a la ventana y revalidar la sesión", async () => {
    await render();
    await generate();
    const dialog = container.querySelector("dialog");
    const openingCount = showModal.mock.calls.length;
    const closingCount = close.mock.calls.length;
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="Copiar código temporal"]'
        )!
        .click();
    });
    expect(mocks.copy).toHaveBeenCalledWith(
      "temporary-code-only-in-memory",
      "2026-12-12T21:10:00Z"
    );
    let resolveLocations!: (value: (typeof location)[]) => void;
    mocks.locations.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLocations = resolve;
        })
    );
    context = {
      ...context,
      session: {
        ...context.session,
        accessToken: "token-actualizado",
        authorization: { ...context.session.authorization },
      },
    };
    mocks.context = context;
    await render();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(15_000);
    });
    expect(container.querySelector("dialog")).toBe(dialog);
    expect(dialog?.open).toBe(true);
    expect(container.textContent).toContain(
      "Código temporal disponible"
    );
    expect(
      container.querySelector<HTMLInputElement>(
        'input[value="temporary-code-only-in-memory"]'
      )
    ).not.toBeNull();
    await act(async () => resolveLocations([location]));
    expect(container.querySelector("dialog")).toBe(dialog);
    expect(showModal).toHaveBeenCalledTimes(openingCount);
    expect(close).toHaveBeenCalledTimes(closingCount);
    expect(mocks.pair).toHaveBeenCalledOnce();
    expect(
      JSON.stringify({ ...localStorage, ...sessionStorage })
    ).not.toContain("temporary-code-only-in-memory");
  });
  it("marca el vencimiento al volver sin cerrar ni generar otro código automáticamente", async () => {
    await render();
    await generate();
    const dialog = container.querySelector("dialog");
    await act(async () => {
      vi.setSystemTime(new Date("2026-12-12T21:11:00Z"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(container.textContent).toContain("Código vencido");
    expect(container.querySelector("dialog")).toBe(dialog);
    expect(dialog?.open).toBe(true);
    expect(mocks.pair).toHaveBeenCalledOnce();
  });
  it("limpia el código al cerrar explícitamente el modal", async () => {
    await render();
    await generate();
    await act(async () => button("Cerrar").click());
    expect(container.querySelector("dialog")).toBeNull();
    await act(async () => button("Conectar un computador").click());
    expect(container.textContent).not.toContain(
      "Código temporal disponible"
    );
    expect(mocks.pair).toHaveBeenCalledOnce();
  });
  it("descarta el código si cambia el miembro de la sesión", async () => {
    await render();
    await generate();
    context = {
      ...context,
      session: {
        ...context.session,
        membership: { ...context.session.membership, id: "4" },
      },
    };
    mocks.context = context;
    await render();
    expect(container.querySelector("dialog")).toBeNull();
    expect(container.textContent).not.toContain(
      "Código temporal disponible"
    );
  });
  it("cierra la conexión si se retira el permiso para conectar equipos", async () => {
    await render();
    await generate();
    context = {
      ...context,
      session: {
        ...context.session,
        authorization: {
          ...context.session.authorization,
          permissions: ["print.settings.manage", "locations.read"],
        },
      },
    };
    mocks.context = context;
    await render();
    expect(container.querySelector("dialog")).toBeNull();
    expect(button("Conectar un computador").disabled).toBe(true);
  });
});

describe("navegación compartida de inventario", () => {
  it("mantiene los mismos tamaños, iconos, orden y estilo al seleccionar maquinaria", async () => {
    const renderHeader = async (active: string) =>
      act(async () =>
        root.render(
          <InventoryWorkspaceHeader
            session={context.session}
            active={active}
            locationId=""
            locations={[location]}
            onLocationChange={() => {}}
            onTabChange={() => {}}
          />
        )
      );
    await renderHeader("stock");
    const nav = container.querySelector("nav")!;
    const navClass = nav.className;
    const headerClass = container.querySelector("h2")!.className;
    const locationClass =
      container.querySelector(".select-field")?.parentElement
        ?.className;
    const names = Array.from(nav.querySelectorAll("button")).map(
      (node) => node.textContent
    );
    const currentClass = nav.querySelector(
      '[aria-current="page"]'
    )!.className;
    await renderHeader("assets");
    const equipmentNav = container.querySelector("nav")!;
    expect(equipmentNav.className).toBe(navClass);
    expect(container.querySelector("h2")!.className).toBe(
      headerClass
    );
    expect(
      container.querySelector(".select-field")?.parentElement
        ?.className
    ).toBe(locationClass);
    expect(
      Array.from(equipmentNav.querySelectorAll("button")).map(
        (node) => node.textContent
      )
    ).toEqual(names);
    expect(equipmentNav.textContent).toContain(
      "Auditoría de inventario"
    );
    expect(
      equipmentNav.querySelector('[aria-current="page"]')!.className
    ).toBe(currentClass);
    expect(
      equipmentNav.querySelector('[aria-current="page"] svg')
    ).not.toBeNull();
  });
});
