import { z } from "zod";
import { ApiError, request } from "../../../lib/http/client";
import { readStoredSession } from "../../auth/services/auth-storage";
import type { AuthSession } from "../../auth/types/auth.types";
import { canAccessLocation, hasPermission } from "../../auth/utils/permissions";
import { getLocations } from "../../business/services/organization.service";

const id = z.string().regex(/^[1-9]\d*$/);
export const pairingInputSchema = z.object({
  locationId: id,
  name: z.string().trim().min(1, "Escribe el nombre del computador.").max(120, "Máximo 120 caracteres."),
}).strict();
const pairingResponse = z.object({
  status: z.literal("success"),
  data: z.object({
    pairingId: z.uuid(),
    // Sin trim ni abreviaturas: el valor copiado debe ser el recibido.
    enrollmentCode: z.string().min(1).max(4096),
    expiresAt: z.iso.datetime({ offset: true }),
    expiresInSeconds: z.number().int().positive(),
  }),
});
export type AgentPairing = z.infer<typeof pairingResponse>["data"];
export const printingAgentSchema = z.object({
  id: z.uuid(), businessId: id, locationId: id,
  installationId: z.uuid(), name: z.string(),
  revokedAt: z.iso.datetime({ offset: true }).nullable(),
  lastSeenAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});
const configurationResponse = z.object({
  status: z.literal("success"),
  data: z.object({ businessId: id, locationId: id, agents: z.array(printingAgentSchema) }),
});
export type PrintingEquipment = z.infer<typeof printingAgentSchema>;
export type PrintingLocation = { id: string; name: string; code: string };
// UI identity must survive token refreshes; codes stay in memory until the
// dialog is explicitly closed, the location changes or access is revoked.
export function printingEquipmentScope(session: AuthSession) {
  return JSON.stringify([session.business.id, session.membership.id]);
}
const generating = new Set<string>();
const revoking = new Set<string>();

export function printingLocations(session: AuthSession) {
  return session.authorization.locationAccess.locations.filter((location) =>
    location.locationType === "POINT_OF_SALE" && location.isActive !== false && location.isSalesLocation !== false);
}
export async function getPrintingEquipmentLocations(session: AuthSession, signal: AbortSignal): Promise<PrintingLocation[]> {
  const assigned = printingLocations(session);
  if (!session.authorization.locationAccess.hasGlobalAccess) return assigned;
  // ADMIN tiene acceso global y el contrato de sesión puede traer locations: [].
  // Reutilizar el catálogo autorizado existente, sin fijar una sede por negocio.
  if (!hasPermission(session, "locations.read")) {
    if (assigned.length) return assigned;
    throw new Error("Tu sesión tiene acceso global, pero necesita permiso para consultar las sedes disponibles.");
  }
  const locations = await getLocations(session, signal, { activeOnly: true });
  return locations.filter((location) => location.isActive && location.isSalesLocation && location.locationType === "POINT_OF_SALE");
}
function assertAccess(session: AuthSession, locationId: string, permission: string) {
  if (!hasPermission(session, permission)) throw new ApiError(403, "FORBIDDEN", "No tienes permiso para esta operación de impresión.");
  if (!canAccessLocation(session, locationId) ||
      (!session.authorization.locationAccess.hasGlobalAccess && !printingLocations(session).some((location) => location.id === locationId))) {
    throw new ApiError(403, "LOCATION_ACCESS_DENIED", "Selecciona una sede autorizada de tu sesión.");
  }
  if (readStoredSession()?.accessToken !== session.accessToken) {
    throw new ApiError(401, "SESSION_CHANGED", "La sesión cambió. Vuelve a abrir Configuración.");
  }
}
export function assertPrintSettingsAccess(session: AuthSession, locationId: string) {
  assertAccess(session, locationId, "print.settings.manage");
}

// No persistir ni cachear el resultado; el código solo vive en el formulario.
export async function createAgentPairing(session: AuthSession, input: unknown) {
  const body = pairingInputSchema.parse(input);
  assertAccess(session, body.locationId, "print.agents.manage");
  const key = JSON.stringify([session.user.id, session.business.id, session.membership.id, body.locationId]);
  if (generating.has(key)) throw new ApiError(409, "PAIRING_IN_PROGRESS", "Ya se está generando un código para esta sede.");
  generating.add(key);
  try {
    // request no reintenta escrituras. No enviar tokens del agente ni IDs de negocio.
    const response = await request("/print-agent-pairings", pairingResponse, {
      method: "POST", accessToken: session.accessToken, body,
    });
    assertAccess(session, body.locationId, "print.agents.manage");
    return response.data;
  } finally { generating.delete(key); }
}
export async function getPrintingEquipment(session: AuthSession, locationId: string, signal: AbortSignal) {
  assertAccess(session, locationId, "print.settings.manage");
  const response = await request(`/print-configuration?locationId=${id.parse(locationId)}`, configurationResponse, {
    accessToken: session.accessToken, signal, cache: "no-store",
  });
  const data = response.data;
  if (data.businessId !== session.business.id || data.locationId !== locationId ||
      data.agents.some((agent) => agent.businessId !== session.business.id || agent.locationId !== locationId)) {
    throw new ApiError(502, "PRINT_CONFIGURATION_MISMATCH", "El listado recibido no corresponde a esta sede.");
  }
  return data.agents;
}
export async function revokePrintingEquipment(session: AuthSession, locationId: string, agentId: string) {
  assertAccess(session, locationId, "print.agents.manage");
  z.uuid().parse(agentId);
  if (revoking.has(agentId)) throw new Error("La retirada de acceso ya está en curso.");
  revoking.add(agentId);
  try {
    const response = await request(`/print-agents/${agentId}/revoke`, z.object({
      status: z.literal("success"), data: z.object({ agentId: z.uuid(), revoked: z.literal(true) }),
    }), { method: "POST", accessToken: session.accessToken, body: { locationId } });
    if (response.data.agentId !== agentId) throw new Error("No se pudo verificar el equipo al que se retiró el acceso.");
  } finally { revoking.delete(agentId); }
}

export function printingServerOrigin(apiBase: string) {
  try {
    const url = new URL(apiBase);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.origin;
  } catch { return null; }
}
export function agentDownloadUrl(value: string) {
  if (!value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
export function pairingSecondsLeft(expiresAt: string, now = Date.now()) {
  const milliseconds = Date.parse(expiresAt) - now;
  return Number.isFinite(milliseconds) ? Math.max(0, Math.ceil(milliseconds / 1000)) : 0;
}
export function pairingTimeLabel(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
export async function copyAgentField(value: string, expiresAt?: string) {
  if (expiresAt && pairingSecondsLeft(expiresAt) === 0) throw new Error("El código está vencido. Genera otro código para continuar.");
  if (!navigator.clipboard?.writeText) throw new Error("No se pudo copiar. Selecciona el campo y cópialo manualmente.");
  try { await navigator.clipboard.writeText(value); }
  catch { throw new Error("No se pudo copiar. Selecciona el campo y cópialo manualmente."); }
}
// Nunca interpolar el mensaje del servidor: podría contener datos de conexión.
export function pairingErrorMessage(cause: unknown) {
  if (cause instanceof ApiError && cause.status === 403) return "No tienes permiso para conectar un computador con esta sede.";
  if (cause instanceof ApiError && cause.status === 401) return "La sesión cambió o venció. Vuelve a ingresar antes de continuar.";
  if (cause instanceof ApiError && cause.status === 404) return "La API no tiene disponible la conexión de equipos. Solicita revisar su despliegue.";
  if (cause instanceof ApiError && cause.status === 400) return "Revisa la sede y el nombre del computador.";
  return "No pudimos confirmar si se generó el código. Comprueba el resultado antes de solicitar otro. No se reintentará automáticamente.";
}
export function isPairingUncertain(cause: unknown) {
  return !(cause instanceof ApiError) || cause.status === 0 || cause.status >= 500;
}
