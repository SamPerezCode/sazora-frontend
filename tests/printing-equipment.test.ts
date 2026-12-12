import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AuthSession } from "../src/features/auth/types/auth.types";

const mocks = vi.hoisted(() => ({ request: vi.fn(), storedSession: vi.fn(), locations: vi.fn() }));
vi.mock("../src/lib/http/client", async (original) => ({ ...await original<object>(), request: mocks.request }));
vi.mock("../src/features/auth/services/auth-storage", () => ({ readStoredSession: mocks.storedSession }));
vi.mock("../src/features/business/services/organization.service", () => ({ getLocations: mocks.locations }));

import { ApiError } from "../src/lib/http/client";
import {
  agentDownloadUrl, copyAgentField, createAgentPairing, getPrintingEquipment,
  getPrintingEquipmentLocations, isPairingUncertain, pairingErrorMessage,
  pairingSecondsLeft, pairingTimeLabel, printingLocations, printingServerOrigin,
  revokePrintingEquipment,
} from "../src/features/printing/services/printing-equipment.service";
import { EquipmentRows, PairingGuide } from "../src/features/printing/components/PrintingEquipmentPanel";

const location = { id: "2", name: "Sede Centro", code: "CENTRO", locationType: "POINT_OF_SALE" as const,
  isDefault: true, isActive: true, isSalesLocation: true };
const agent = {
  id: "00000000-0000-4000-8000-000000000001", businessId: "1", locationId: "2",
  installationId: "00000000-0000-4000-8000-000000000002", name: "Caja principal",
  revokedAt: null, lastSeenAt: "2026-12-12T19:01:00.000Z", createdAt: "2026-12-12T18:00:00.000Z",
};
const pairing = {
  pairingId: "00000000-0000-4000-8000-000000000003",
  enrollmentCode: "AbCd_0123456789-".repeat(3).slice(0, 43),
  expiresAt: "2026-12-12T19:10:00.000Z", expiresInSeconds: 600,
};
let session: AuthSession;
let writeText: ReturnType<typeof vi.fn>;
let persist: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetAllMocks();
  session = {
    user: { id: "8", fullName: "Administrador" }, business: { id: "1", name: "Negocio", slug: "negocio" },
    membership: { id: "3" }, accessToken: "personal-test-token",
    authorization: { roles: ["ADMIN"], permissions: ["print.agents.manage", "print.settings.manage", "locations.read"],
      locationAccess: { hasGlobalAccess: false, defaultLocationId: "2", locations: [location] } },
  } as AuthSession;
  mocks.storedSession.mockReturnValue(session);
  mocks.locations.mockResolvedValue([location]);
  writeText = vi.fn().mockResolvedValue(undefined);
  persist = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.stubGlobal("localStorage", { setItem: persist });
  vi.stubGlobal("sessionStorage", { setItem: persist });
  mocks.request.mockImplementation(async (path: string, schema: { parse: (value: unknown) => unknown }) => {
    const data = path === "/print-agent-pairings" ? pairing
      : path.endsWith("/revoke") ? { agentId: agent.id, revoked: true }
      : { businessId: "1", locationId: "2", agents: [agent] };
    return schema.parse({ status: "success", data });
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("equipos de impresión", () => {
  it("genera el código con sesión personal, sede y nombre, sin crear trabajos", async () => {
    const result = await createAgentPairing(session, { locationId: "2", name: "  Caja principal  " });
    expect(result.enrollmentCode).toBe(pairing.enrollmentCode);
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.request.mock.calls[0][0]).toBe("/print-agent-pairings");
    expect(mocks.request.mock.calls[0][2]).toEqual({
      method: "POST", accessToken: session.accessToken, body: { locationId: "2", name: "Caja principal" },
    });
    expect(persist).not.toHaveBeenCalled();
  });
  it.each(["", " ", "a".repeat(121)])("rechaza un nombre inválido sin llamar al backend", async (name) => {
    await expect(createAgentPairing(session, { locationId: "2", name })).rejects.toThrow();
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("bloquea doble envío durante la generación", async () => {
    let release!: (value: unknown) => void;
    mocks.request.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const first = createAgentPairing(session, { locationId: "2", name: "Caja" });
    await expect(createAgentPairing(session, { locationId: "2", name: "Caja" })).rejects.toMatchObject({ code: "PAIRING_IN_PROGRESS" });
    expect(mocks.request).toHaveBeenCalledOnce();
    release({ status: "success", data: pairing });
    await first;
  });
  it("no reintenta automáticamente una respuesta perdida", async () => {
    const error = new ApiError(0, "NETWORK_ERROR", "Respuesta perdida");
    mocks.request.mockRejectedValueOnce(error);
    await expect(createAgentPairing(session, { locationId: "2", name: "Caja" })).rejects.toBe(error);
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(isPairingUncertain(error)).toBe(true);
    expect(pairingErrorMessage(error)).toContain("No se reintentará automáticamente");
  });
  it("separa permiso de generar códigos del permiso de consultar", async () => {
    session.authorization.permissions = ["print.agents.manage"];
    await createAgentPairing(session, { locationId: "2", name: "Caja" });
    await expect(getPrintingEquipment(session, "2", new AbortController().signal)).rejects.toMatchObject({ status: 403 });
    expect(mocks.request).toHaveBeenCalledOnce();
    mocks.request.mockClear();
    session.authorization.permissions = ["print.settings.manage"];
    await getPrintingEquipment(session, "2", new AbortController().signal);
    await expect(createAgentPairing(session, { locationId: "2", name: "Caja" })).rejects.toMatchObject({ status: 403 });
    expect(mocks.request).toHaveBeenCalledOnce();
  });
  it("rechaza sedes ajenas y no acepta una sesión cambiada", async () => {
    await expect(createAgentPairing(session, { locationId: "999", name: "Caja" })).rejects.toMatchObject({ code: "LOCATION_ACCESS_DENIED" });
    mocks.storedSession.mockReturnValue({ accessToken: "otra-sesion" });
    await expect(createAgentPairing(session, { locationId: "2", name: "Caja" })).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("descarta el código si cambia la sesión mientras se genera", async () => {
    mocks.request.mockImplementationOnce(async () => {
      mocks.storedSession.mockReturnValue({ accessToken: "otra-sesion" });
      return { status: "success", data: pairing };
    });
    await expect(createAgentPairing(session, { locationId: "2", name: "Caja" })).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(persist).not.toHaveBeenCalled();
  });
  it("consulta el contrato existente por sede sin retener credenciales", async () => {
    const result = await getPrintingEquipment(session, "2", new AbortController().signal);
    expect(result).toEqual([agent]);
    expect(mocks.request.mock.calls[0][0]).toBe("/print-configuration?locationId=2");
    expect(mocks.request.mock.calls[0][2].method).toBeUndefined();
    expect(persist).not.toHaveBeenCalled();
  });
  it("rechaza listados de otro negocio o sede", async () => {
    mocks.request.mockResolvedValue({ status: "success", data: { businessId: "1", locationId: "2", agents: [{ ...agent, locationId: "999" }] } });
    await expect(getPrintingEquipment(session, "2", new AbortController().signal)).rejects.toMatchObject({ code: "PRINT_CONFIGURATION_MISMATCH" });
  });
  it("carga las sedes globales del administrador y filtra sedes inhabilitadas", async () => {
    session.authorization.locationAccess = { hasGlobalAccess: true, defaultLocationId: null, locations: [] };
    mocks.locations.mockResolvedValue([location, { ...location, id: "3", isActive: false },
      { ...location, id: "4", locationType: "PRODUCTION_WAREHOUSE" }, { ...location, id: "5", isSalesLocation: false }]);
    expect(await getPrintingEquipmentLocations(session, new AbortController().signal)).toEqual([location]);
    expect(mocks.locations).toHaveBeenCalledOnce();
  });
  it("usa las sedes asignadas sin requerir permiso adicional de catálogo", async () => {
    session.authorization.permissions = ["print.agents.manage"];
    expect(await getPrintingEquipmentLocations(session, new AbortController().signal)).toEqual([location]);
    expect(printingLocations(session)).toEqual([location]);
    expect(mocks.locations).not.toHaveBeenCalled();
  });
  it("retira el acceso con el cuerpo real sin generar códigos o trabajos", async () => {
    await revokePrintingEquipment(session, "2", agent.id);
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.request.mock.calls[0][0]).toBe(`/print-agents/${agent.id}/revoke`);
    expect(mocks.request.mock.calls[0][2].body).toEqual({ locationId: "2" });
  });
});

describe("datos de conexión y vencimiento", () => {
  it("deriva el origen HTTPS de la API, con puerto y sin rutas o parámetros", () => {
    expect(printingServerOrigin("https://api.ejemplo.com:8443/api/v1/?x=1#section")).toBe("https://api.ejemplo.com:8443");
    expect(printingServerOrigin("https://otra-api.ejemplo.com/api")).toBe("https://otra-api.ejemplo.com");
    expect(printingServerOrigin("http://localhost:3000/api")).toBeNull();
    expect(printingServerOrigin("https://usuario:clave@api.ejemplo.com/api")).toBeNull();
    expect(printingServerOrigin("no-es-una-url")).toBeNull();
  });
  it("no inventa una descarga y solo permite enlaces HTTPS configurados", () => {
    expect(agentDownloadUrl("")).toBeNull();
    expect(agentDownloadUrl("C:\\release\\agente.exe")).toBeNull();
    expect(agentDownloadUrl("javascript:alert(1)")).toBeNull();
    expect(agentDownloadUrl("https://descargas.ejemplo.com/agente.exe")).toBe("https://descargas.ejemplo.com/agente.exe");
  });
  it("copia exactamente servidor, nombre y código, sin transformar valores", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-12T19:00:00.000Z"));
    for (const value of ["https://api.ejemplo.com:8443", "Caja principal", pairing.enrollmentCode, " valor sin recortar "]) {
      await copyAgentField(value, pairing.expiresAt);
      expect(writeText).toHaveBeenLastCalledWith(value);
    }
    expect(persist).not.toHaveBeenCalled();
  });
  it("calcula el vencimiento por fecha absoluta aunque se suspenda la pestaña", () => {
    expect(pairingSecondsLeft(pairing.expiresAt, Date.parse("2026-12-12T19:00:00.000Z"))).toBe(600);
    expect(pairingTimeLabel(600)).toBe("10:00");
    expect(pairingSecondsLeft(pairing.expiresAt, Date.parse("2026-12-12T19:09:59.999Z"))).toBe(1);
    expect(pairingSecondsLeft(pairing.expiresAt, Date.parse(pairing.expiresAt))).toBe(0);
    expect(pairingSecondsLeft(pairing.expiresAt, Date.parse("2026-12-12T20:00:00.000Z"))).toBe(0);
  });
  it("no copia un código vencido aunque el botón todavía no se haya actualizado", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-12T20:00:00.000Z"));
    await expect(copyAgentField(pairing.enrollmentCode, pairing.expiresAt)).rejects.toThrow("vencido");
    expect(writeText).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("no incluye códigos en errores ni reportes", async () => {
    writeText.mockRejectedValue(new Error(pairing.enrollmentCode));
    await expect(copyAgentField(pairing.enrollmentCode)).rejects.toThrow("No se pudo copiar");
    expect(pairingErrorMessage(new ApiError(500, "SERVER_ERROR", pairing.enrollmentCode))).not.toContain(pairing.enrollmentCode);
  });
});

describe("presentación de equipos y guía", () => {
  it("muestra el código completo y sus tres campos sin afirmar que ya se conectó", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-12T19:00:00.000Z"));
    const html = renderToStaticMarkup(createElement(PairingGuide, {
      pairing, name: "Caja principal", locationName: "Sede Centro", server: "https://api.ejemplo.com", zone: "America/Bogota", busy: false, onGenerate: vi.fn(),
    }));
    expect(html).toContain(pairing.enrollmentCode);
    expect(html).toContain("Dirección del servidor"); expect(html).toContain("Nombre del computador");
    expect(html).toContain("Código temporal"); expect(html).toContain("10:00");
    expect(html).toContain("se registrará cuando completes");
    expect(html).not.toContain("personal-test-token");
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("deshabilita copiar al vencer y ofrece regeneración únicamente explícita", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-12T20:00:00.000Z"));
    const regenerate = vi.fn();
    const html = renderToStaticMarkup(createElement(PairingGuide, {
      pairing, name: "Caja principal", locationName: "Sede Centro", server: "https://api.ejemplo.com", zone: "America/Bogota", busy: false, onGenerate: regenerate,
    }));
    expect(html).toContain("Código vencido"); expect(html).toContain("Generar otro código");
    expect(html.match(/<button[^>]*aria-label="Copiar código temporal"[^>]*>/)?.[0]).toContain("disabled");
    expect(html).toContain("Caja principal"); expect(html).toContain("Sede Centro");
    expect(regenerate).not.toHaveBeenCalled(); expect(mocks.request).not.toHaveBeenCalled();
  });
  it("distingue registro y comunicación, y respeta el permiso de retirada", () => {
    const html = renderToStaticMarkup(createElement(EquipmentRows, { agents: [agent], locationName: "Sede Centro", zone: "America/Bogota", canManage: false, disabled: false, onRevoke: vi.fn() }));
    expect(html).toContain("Registrado"); expect(html).toContain("Última comunicación registrada");
    expect(html).not.toContain("Retirar acceso"); expect(html).not.toContain("Conectado ahora");
    expect(html).not.toContain("Impresión automática activa"); expect(html).toContain("Datos para soporte");
    expect(mocks.request).not.toHaveBeenCalled();
  });
});
