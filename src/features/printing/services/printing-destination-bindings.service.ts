import { z } from "zod";
import { ApiError, request } from "../../../lib/http/client";
import type { AuthSession } from "../../auth/types/auth.types";
import {
  assertPrintSettingsAccess,
  printingAgentSchema,
} from "./printing-equipment.service";

const id = z.string().regex(/^[1-9]\d*$/);
export const printDestinationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("CUSTOMER_DOCUMENTS") }).strict(),
  z
    .object({
      kind: z.literal("PREPARATION_AREA"),
      preparationAreaId: id,
    })
    .strict(),
]);
const namedDestination = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("CUSTOMER_DOCUMENTS"),
    name: z.string().min(1),
  }),
  z.object({
    kind: z.literal("PREPARATION_AREA"),
    preparationAreaId: id,
    name: z.string().min(1),
  }),
]);
const printerSchema = z.object({
  id: z.uuid(),
  businessId: id,
  locationId: id,
  agentId: z.uuid(),
  name: z.string(),
  isActive: z.boolean(),
  activeJobId: z.string().nullable().optional(),
});
const bindingSchema = z.object({
  businessId: id,
  locationId: id,
  destinationKey: z.string(),
  destination: printDestinationSchema,
  printerId: z.uuid(),
});
const configurationSchema = z.object({
  businessId: id,
  locationId: id,
  agents: z.array(printingAgentSchema),
  printers: z.array(printerSchema),
  bindings: z.array(bindingSchema),
  destinations: z.array(namedDestination),
});
const configurationResponse = z.object({
  status: z.literal("success"),
  data: configurationSchema,
});
const inputSchema = z
  .object({
    locationId: id,
    destination: printDestinationSchema,
    printerId: z.uuid(),
  })
  .strict();

export type PrintDestination = z.infer<typeof printDestinationSchema>;
export type PrintingConfiguration = z.infer<
  typeof configurationSchema
>;
export type NamedPrintDestination =
  PrintingConfiguration["destinations"][number];
export type DestinationChange = {
  destination: PrintDestination;
  printerId: string;
  beforePrinterId: string | null;
};
export type DestinationChangeResult = {
  status:
    "CONFIRMED" | "CONFLICT" | "UNAVAILABLE" | "PENDING" | "FAILED";
  message: string;
  configuration?: PrintingConfiguration;
};
export const destinationIdentity = (destination: PrintDestination) =>
  destination.kind === "CUSTOMER_DOCUMENTS"
    ? destination.kind
    : `PREPARATION_AREA:${destination.preparationAreaId}`;
export const cleanPrintDestination = (
  destination: PrintDestination
): PrintDestination =>
  printDestinationSchema.parse(
    destination.kind === "CUSTOMER_DOCUMENTS"
      ? { kind: destination.kind }
      : {
          kind: destination.kind,
          preparationAreaId: destination.preparationAreaId,
        }
  );
export function destinationAssignment(
  configuration: PrintingConfiguration,
  destination: PrintDestination
) {
  const key = destinationIdentity(destination);
  const binding = configuration.bindings.find(
    (value) => destinationIdentity(value.destination) === key
  );
  const printer = binding
    ? configuration.printers.find(
        (value) => value.id === binding.printerId
      )
    : undefined;
  const agent = printer
    ? configuration.agents.find(
        (value) => value.id === printer.agentId
      )
    : undefined;
  return {
    binding,
    printer,
    agent,
    printerId: binding?.printerId ?? null,
    ownerUnknown: !!binding && (!printer || !agent),
  };
}
export function availableDestinationPrinters(
  configuration: PrintingConfiguration
) {
  return configuration.printers.filter(
    (printer) =>
      printer.isActive &&
      printer.businessId === configuration.businessId &&
      printer.locationId === configuration.locationId &&
      configuration.agents.some(
        (agent) =>
          agent.id === printer.agentId &&
          agent.businessId === configuration.businessId &&
          agent.locationId === configuration.locationId &&
          agent.revokedAt === null
      )
  );
}
export async function getPrintingDestinations(
  session: AuthSession,
  locationId: string,
  signal?: AbortSignal
): Promise<PrintingConfiguration> {
  assertPrintSettingsAccess(session, locationId);
  const result = await request(
    `/print-configuration?locationId=${id.parse(locationId)}`,
    configurationResponse,
    { accessToken: session.accessToken, signal, cache: "no-store" }
  );
  assertPrintSettingsAccess(session, locationId);
  const config = result.data;
  if (
    config.businessId !== session.business.id ||
    config.locationId !== locationId ||
    [...config.agents, ...config.printers, ...config.bindings].some(
      (value) =>
        value.businessId !== session.business.id ||
        value.locationId !== locationId
    )
  )
    throw new ApiError(
      502,
      "PRINT_CONFIGURATION_MISMATCH",
      "La configuración recibida no corresponde a esta sede y negocio."
    );
  for (const values of [
    config.agents.map((value) => value.id),
    config.printers.map((value) => value.id),
    config.bindings.map((value) =>
      destinationIdentity(value.destination)
    ),
    config.destinations.map(destinationIdentity),
  ]) {
    if (new Set(values).size !== values.length)
      throw new ApiError(
        502,
        "PRINT_CONFIGURATION_AMBIGUOUS",
        "La configuración contiene registros duplicados. Solicita al backend revisar la configuración antes de cambiar destinos."
      );
  }
  return config;
}
const locks = new Set<string>();
const errorText = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "No se pudo completar el cambio.";
export async function reconcileDestinationChange(
  session: AuthSession,
  locationId: string,
  change: DestinationChange
): Promise<DestinationChangeResult> {
  try {
    const configuration = await getPrintingDestinations(
      session,
      locationId
    );
    if (
      destinationAssignment(configuration, change.destination)
        .printerId === change.printerId
    )
      return {
        status: "CONFIRMED",
        configuration,
        message: "Asignación confirmada con el servidor.",
      };
    return {
      status: "PENDING",
      configuration,
      message:
        "Cambio pendiente de comprobar. La asignación consultada no coincide con la selección; revisa el resultado antes de solicitar otro cambio.",
    };
  } catch {
    return {
      status: "PENDING",
      message:
        "Cambio pendiente de comprobar. No pudimos consultar la configuración; no se reenviará la solicitud automáticamente.",
    };
  }
}
export async function changePrintingDestination(
  session: AuthSession,
  locationId: string,
  change: DestinationChange
): Promise<DestinationChangeResult> {
  assertPrintSettingsAccess(session, locationId);
  const destination = cleanPrintDestination(change.destination);
  const body = inputSchema.parse({
    locationId,
    destination,
    printerId: change.printerId,
  });
  const lockKey = JSON.stringify([
    session.business.id,
    locationId,
    destinationIdentity(destination),
  ]);
  if (locks.has(lockKey))
    throw new Error("Ya se está guardando este destino.");
  locks.add(lockKey);
  try {
    const current = await getPrintingDestinations(
      session,
      locationId
    );
    if (
      !current.destinations.some(
        (value) =>
          destinationIdentity(value) ===
          destinationIdentity(destination)
      )
    )
      return {
        status: "UNAVAILABLE",
        configuration: current,
        message:
          "Este destino ya no está disponible. Actualiza la configuración y revisa la selección.",
      };
    if (
      destinationAssignment(current, destination).printerId !==
      change.beforePrinterId
    )
      return {
        status: "CONFLICT",
        configuration: current,
        message:
          "La asignación cambió desde que abriste el formulario. Revisa el estado actual y vuelve a seleccionar la impresora antes de confirmar.",
      };
    if (
      !availableDestinationPrinters(current).some(
        (printer) => printer.id === change.printerId
      )
    )
      return {
        status: "UNAVAILABLE",
        configuration: current,
        message:
          "La impresora seleccionada o su equipo ya no están disponibles. Revisa la selección.",
      };
    if (change.printerId === change.beforePrinterId)
      return {
        status: "CONFIRMED",
        configuration: current,
        message:
          "La impresora seleccionada ya está asignada a este destino. No fue necesario guardar otro cambio.",
      };
    let failure: unknown = null;
    try {
      assertPrintSettingsAccess(session, locationId);
      const result = await request(
        "/print-destination-bindings",
        z.object({
          status: z.literal("success"),
          data: z.object({ binding: bindingSchema }),
        }),
        { accessToken: session.accessToken, method: "PUT", body }
      );
      const binding = result.data.binding;
      if (
        binding.businessId !== session.business.id ||
        binding.locationId !== locationId ||
        destinationIdentity(binding.destination) !==
          destinationIdentity(destination) ||
        binding.printerId !== change.printerId
      )
        throw new Error(
          "El servidor devolvió una asignación diferente. Requiere comprobación."
        );
    } catch (error) {
      failure = error;
    }
    const checked = await reconcileDestinationChange(
      session,
      locationId,
      change
    );
    if (checked.status === "CONFIRMED") return checked;
    if (
      failure instanceof ApiError &&
      failure.status >= 400 &&
      failure.status < 500 &&
      checked.configuration
    ) {
      if (
        destinationAssignment(checked.configuration, destination)
          .printerId !== change.beforePrinterId
      )
        return {
          status: "CONFLICT",
          configuration: checked.configuration,
          message:
            "La configuración actual cambió. Revisa la asignación antes de continuar.",
        };
      return {
        status: "FAILED",
        configuration: checked.configuration,
        message: errorText(failure),
      };
    }
    return checked;
  } finally {
    locks.delete(lockKey);
  }
}
