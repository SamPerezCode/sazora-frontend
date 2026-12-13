// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  beforeEach,
  afterEach,
  describe,
  it,
  expect,
  vi,
} from "vitest";
import type { AuthSession } from "../src/features/auth/types/auth.types";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  storedSession: vi.fn(),
}));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
}));
vi.mock("../src/features/auth/services/auth-storage", () => ({
  readStoredSession: mocks.storedSession,
}));
import { ApiError } from "../src/lib/http/client";
import {
  availableDestinationPrinters,
  changePrintingDestination,
  destinationAssignment,
  destinationIdentity,
  getPrintingDestinations,
  reconcileDestinationChange,
  type PrintingConfiguration,
  type PrintDestination,
} from "../src/features/printing/services/printing-destination-bindings.service";
import { PrintingDestinationBindingsPanel } from "../src/features/printing/components/PrintingDestinationBindingsPanel";

const oldAgentId = "00000000-0000-4000-8000-000000000001",
  newAgentId = "00000000-0000-4000-8000-000000000002";
const oldPrinterId = "00000000-0000-4000-8000-000000000003",
  newPrinterId = "00000000-0000-4000-8000-000000000004",
  alternatePrinterId = "00000000-0000-4000-8000-000000000005";
const cash = { kind: "CUSTOMER_DOCUMENTS" as const };
const area = {
  kind: "PREPARATION_AREA" as const,
  preparationAreaId: "9",
};
const binding = (
  destination: PrintDestination,
  printerId: string
) => ({
  businessId: "1",
  locationId: "2",
  destinationKey: destinationIdentity(destination),
  destination,
  printerId,
});
function fixture(): PrintingConfiguration {
  const common = {
    businessId: "1",
    locationId: "2",
    lastSeenAt: null,
    createdAt: "2026-12-12T19:00:00Z",
  };
  return {
    businessId: "1",
    locationId: "2",
    agents: [
      {
        ...common,
        id: oldAgentId,
        installationId: oldAgentId,
        name: "Equipo anterior",
        revokedAt: "2026-12-13T10:00:00Z",
      },
      {
        ...common,
        id: newAgentId,
        installationId: newAgentId,
        name: "Equipo nuevo",
        revokedAt: null,
      },
    ],
    printers: [
      {
        businessId: "1",
        locationId: "2",
        id: oldPrinterId,
        agentId: oldAgentId,
        name: "Impresora anterior",
        isActive: true,
      },
      {
        businessId: "1",
        locationId: "2",
        id: newPrinterId,
        agentId: newAgentId,
        name: "Impresora nueva",
        isActive: true,
      },
      {
        businessId: "1",
        locationId: "2",
        id: alternatePrinterId,
        agentId: newAgentId,
        name: "Impresora alternativa",
        isActive: true,
      },
    ],
    bindings: [
      binding(cash, oldPrinterId),
      binding(area, oldPrinterId),
    ],
    destinations: [
      { ...cash, name: "Caja / documentos" },
      { ...area, name: "Área Norte" },
    ],
  };
}
let session: AuthSession, config: PrintingConfiguration;
const signal = () => new AbortController().signal;
beforeEach(() => {
  vi.resetAllMocks();
  session = {
    user: { id: "8" },
    business: { id: "1" },
    membership: { id: "3" },
    accessToken: "personal-session-test",
    authorization: {
      roles: [],
      permissions: ["print.settings.manage"],
      locationAccess: {
        hasGlobalAccess: false,
        defaultLocationId: "2",
        locations: [
          {
            id: "2",
            isActive: true,
            locationType: "POINT_OF_SALE",
            isSalesLocation: true,
          },
        ],
      },
    },
  } as AuthSession;
  config = fixture();
  mocks.storedSession.mockImplementation(() => session);
  mocks.request.mockImplementation(
    async (
      path: string,
      schema: { parse: (data: unknown) => unknown },
      options: {
        method?: string;
        body?: { destination: PrintDestination; printerId: string };
      }
    ) => {
      if (
        path === "/print-destination-bindings" &&
        options.method === "PUT"
      ) {
        const value = binding(
          options.body!.destination,
          options.body!.printerId
        );
        config.bindings = [
          ...config.bindings.filter(
            (row) => row.destinationKey !== value.destinationKey
          ),
          value,
        ];
        return schema.parse({
          status: "success",
          data: { binding: value },
        });
      }
      if (path === "/print-configuration?locationId=2")
        return schema.parse({
          status: "success",
          data: structuredClone(config),
        });
      throw new Error("Ruta no permitida en esta prueba: " + path);
    }
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const change = (destination: PrintDestination = cash) => ({
  destination,
  printerId: newPrinterId,
  beforePrinterId: oldPrinterId,
});
const writes = () =>
  mocks.request.mock.calls.filter(
    ([, , options]) => options?.method && options.method !== "GET"
  );

describe("asignaciones administrativas de impresión", () => {
  it("consulta la sede seleccionada con sesión personal y conserva al propietario revocado", async () => {
    const value = await getPrintingDestinations(
      session,
      "2",
      signal()
    );
    expect(
      destinationAssignment(value, cash).agent?.revokedAt
    ).not.toBeNull();
    expect(destinationAssignment(value, cash).printerId).toBe(
      oldPrinterId
    );
    expect(mocks.request.mock.calls[0][2]).toMatchObject({
      accessToken: session.accessToken,
      cache: "no-store",
    });
  });
  it.each([cash, area])(
    "asigna Caja o área mediante un único PUT con el payload admitido",
    async (destination) => {
      const result = await changePrintingDestination(
        session,
        "2",
        change(destination)
      );
      expect(result.status).toBe("CONFIRMED");
      expect(writes()).toHaveLength(1);
      expect(writes()[0][0]).toBe("/print-destination-bindings");
      expect(writes()[0][2].body).toEqual({
        locationId: "2",
        destination,
        printerId: newPrinterId,
      });
      expect(writes()[0][2].body).not.toHaveProperty(
        "expectedPrinterId"
      );
      expect(mocks.request.mock.calls.map((call) => call[0])).toEqual(
        [
          "/print-configuration?locationId=2",
          "/print-destination-bindings",
          "/print-configuration?locationId=2",
        ]
      );
    }
  );
  it("permite compartir una impresora entre varios destinos sin revocar ni borrar", async () => {
    await changePrintingDestination(session, "2", change(cash));
    await changePrintingDestination(session, "2", change(area));
    expect(
      config.bindings.every((row) => row.printerId === newPrinterId)
    ).toBe(true);
    expect(
      writes().every(
        (call) =>
          call[0] === "/print-destination-bindings" &&
          call[2].method === "PUT"
      )
    ).toBe(true);
  });
  it("excluye como destino nuevo impresoras inactivas, agentes revocados, propietarios desconocidos y otras sedes o negocios", () => {
    const value = fixture();
    value.printers.push(
      {
        ...value.printers[1],
        id: crypto.randomUUID(),
        isActive: false,
      },
      {
        ...value.printers[1],
        id: crypto.randomUUID(),
        locationId: "3",
      },
      {
        ...value.printers[1],
        id: crypto.randomUUID(),
        businessId: "9",
      },
      {
        ...value.printers[1],
        id: crypto.randomUUID(),
        agentId: crypto.randomUUID(),
      }
    );
    expect(
      availableDestinationPrinters(value).map((printer) => printer.id)
    ).toEqual([newPrinterId, alternatePrinterId]);
  });
  it("bloquea sin permisos, sin acceso a la sede y si cambia la sesión", async () => {
    session.authorization.permissions = [];
    await expect(
      getPrintingDestinations(session, "2", signal())
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      changePrintingDestination(session, "2", change())
    ).rejects.toMatchObject({ status: 403 });
    session.authorization.permissions = ["print.settings.manage"];
    await expect(
      getPrintingDestinations(session, "3", signal())
    ).rejects.toMatchObject({ status: 403 });
    mocks.storedSession.mockReturnValue({
      ...session,
      accessToken: "otra-sesion",
    });
    await expect(
      changePrintingDestination(session, "2", change())
    ).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("detecta cambios concurrentes antes de guardar y exige revisión sin hacer PUT", async () => {
    config.bindings[0] = binding(cash, alternatePrinterId);
    const result = await changePrintingDestination(
      session,
      "2",
      change()
    );
    expect(result.status).toBe("CONFLICT");
    expect(result.configuration?.bindings[0].printerId).toBe(
      alternatePrinterId
    );
    expect(writes()).toHaveLength(0);
  });
  it("vuelve a validar la disponibilidad de la impresora antes de confirmar", async () => {
    config.agents[1].revokedAt = "2026-12-13T21:00:00Z";
    expect(
      (await changePrintingDestination(session, "2", change())).status
    ).toBe("UNAVAILABLE");
    expect(writes()).toHaveLength(0);
  });
  it("bloquea el doble envío mientras se comprueba el mismo destino", async () => {
    let release!: (value: unknown) => void;
    const original = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const first = changePrintingDestination(session, "2", change());
    await expect(
      changePrintingDestination(session, "2", change())
    ).rejects.toThrow("Ya se está guardando");
    release({ status: "success", data: config });
    await first;
    expect(writes()).toHaveLength(1);
    expect(original).toBeDefined();
  });
  it("concilia una respuesta perdida si el servidor ya tiene la asignación esperada", async () => {
    const original = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      async (path, schema, options) => {
        if (options.method === "PUT") {
          config.bindings[0] = binding(cash, newPrinterId);
          throw new ApiError(0, "NETWORK_ERROR", "Respuesta perdida");
        }
        return original(path, schema, options);
      }
    );
    expect(
      (await changePrintingDestination(session, "2", change())).status
    ).toBe("CONFIRMED");
    expect(writes()).toHaveLength(1);
  });
  it("no confirma el éxito del PUT hasta consultar la configuración", async () => {
    const original = mocks.request.getMockImplementation()!;
    let after = false;
    mocks.request.mockImplementation(
      async (path, schema, options) => {
        if (options.method === "PUT") {
          after = true;
          return original(path, schema, options);
        }
        if (after)
          throw new ApiError(
            0,
            "NETWORK_ERROR",
            "No se pudo consultar"
          );
        return original(path, schema, options);
      }
    );
    const result = await changePrintingDestination(
      session,
      "2",
      change()
    );
    expect(result.status).toBe("PENDING");
    expect(result.message).toContain("Cambio pendiente de comprobar");
    expect(writes()).toHaveLength(1);
  });
  it("una conciliación pendiente solo consulta y nunca vuelve a guardar", async () => {
    const result = await reconcileDestinationChange(
      session,
      "2",
      change()
    );
    expect(result.status).toBe("PENDING");
    expect(writes()).toHaveLength(0);
    expect(mocks.request).toHaveBeenCalledOnce();
  });
  it("conserva resultados independientes si falla el traslado de otro destino", async () => {
    const first = await changePrintingDestination(
      session,
      "2",
      change(cash)
    );
    const original = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      async (path, schema, options) => {
        if (options.method === "PUT")
          throw new ApiError(
            409,
            "PRINT_PRINTER_UNAVAILABLE",
            "Impresora no disponible"
          );
        return original(path, schema, options);
      }
    );
    const second = await changePrintingDestination(
      session,
      "2",
      change(area)
    );
    expect(first.status).toBe("CONFIRMED");
    expect(second.status).toBe("FAILED");
    expect(destinationAssignment(config, cash).printerId).toBe(
      newPrinterId
    );
    expect(destinationAssignment(config, area).printerId).toBe(
      oldPrinterId
    );
  });
  it("no trata una asignación con propietario incompleto como sin asignar", () => {
    config.agents = config.agents.filter(
      (agent) => agent.id !== oldAgentId
    );
    const value = destinationAssignment(config, cash);
    expect(value.ownerUnknown).toBe(true);
    expect(value.binding).toBeDefined();
    expect(value.printerId).toBe(oldPrinterId);
  });
  it("rechaza respuestas de otro negocio o sede y configuraciones ambiguas", async () => {
    config.printers[0].locationId = "3";
    await expect(
      getPrintingDestinations(session, "2")
    ).rejects.toMatchObject({ code: "PRINT_CONFIGURATION_MISMATCH" });
    config = fixture();
    config.bindings.push(binding(cash, newPrinterId));
    await expect(
      getPrintingDestinations(session, "2")
    ).rejects.toMatchObject({
      code: "PRINT_CONFIGURATION_AMBIGUOUS",
    });
  });
  it("no ofrece falsas garantías de disponibilidad cuando el registro no tiene última comunicación", () => {
    expect(config.agents[1].lastSeenAt).toBeNull();
    expect(
      availableDestinationPrinters(config).map((value) => value.id)
    ).toContain(newPrinterId);
  });
});

describe("interfaz de administración de destinos", () => {
  let root: Root, container: HTMLDivElement;
  const renderPanel = async () =>
    act(async () =>
      root.render(
        <PrintingDestinationBindingsPanel
          session={session}
          location={{ id: "2", name: "Sede de prueba", code: "SEDE" }}
          zone="America/Bogota"
          revision={0}
          onChanged={() => {}}
        />
      )
    );
  const button = (name: string) => {
    const value = Array.from(
      container.querySelectorAll("button")
    ).find((button) => button.textContent?.trim() === name);
    if (!value) throw new Error("Botón no encontrado: " + name);
    return value;
  };
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(
      HTMLDialogElement.prototype,
      "showModal"
    ).mockImplementation(function (this: HTMLDialogElement) {
      this.open = true;
    });
    vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(
      function (this: HTMLDialogElement) {
        this.open = false;
      }
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  it("muestra la asignación revocada, sus nombres reales y una fila por destino", async () => {
    await renderPanel();
    expect(container.textContent).toContain(
      "Dónde imprime cada documento"
    );
    expect(
      container.querySelectorAll(
        'section[aria-label="Caja / documentos"]'
      )
    ).toHaveLength(1);
    const row = container.querySelector(
      'section[aria-label="Caja / documentos"]'
    )!;
    expect(row.textContent).toContain(
      "Equipo anterior / Impresora anterior"
    );
    expect(row.textContent).toContain(
      "El equipo anterior tiene el acceso retirado"
    );
    expect(row.textContent).not.toContain("Sin asignar");
    expect(container.textContent).not.toContain("Conectado ahora");
    expect(container.textContent).not.toContain(
      "Impresión automática activa"
    );
  });
  it("cancelar el formulario no cambia ninguna asignación", async () => {
    await renderPanel();
    await act(async () => button("Cambiar impresora").click());
    expect(container.querySelector("dialog")?.open).toBe(true);
    await act(async () => button("Cancelar").click());
    expect(container.querySelector("dialog")).toBeNull();
    expect(writes()).toHaveLength(0);
    expect(config.bindings[0].printerId).toBe(oldPrinterId);
  });
  it("presenta la dependencia del backend sin inventar al propietario", async () => {
    config.printers = config.printers.filter(
      (printer) => printer.id !== oldPrinterId
    );
    await renderPanel();
    expect(container.textContent).toContain(
      "backend no devolvió información suficiente"
    );
    expect(button("Cambiar impresora").disabled).toBe(true);
    expect(container.textContent).not.toContain("Sin asignar");
  });
  it("no consulta ni permite asignaciones cuando falta el permiso", async () => {
    session.authorization.permissions = [];
    await renderPanel();
    expect(container.textContent).toContain("No tienes permiso");
    expect(mocks.request).not.toHaveBeenCalled();
  });
});
