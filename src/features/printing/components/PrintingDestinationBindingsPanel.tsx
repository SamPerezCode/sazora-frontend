import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ArrowRight, ChevronDown, Printer, RefreshCw } from "lucide-react";
import { Alert } from "../../../components/feedback/Alert";
import { SelectField } from "../../../components/forms/SelectField";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { hasPermission } from "../../auth/utils/permissions";
import type { AuthSession } from "../../auth/types/auth.types";
import { useCashResource } from "../../cash/hooks/useCashResource";
import { cashDate } from "../../cash/utils/cash-format";
import {
  printingEquipmentScope,
  type PrintingLocation,
} from "../services/printing-equipment.service";
import {
  availableDestinationPrinters,
  changePrintingDestination,
  cleanPrintDestination,
  destinationAssignment,
  destinationIdentity,
  getPrintingDestinations,
  reconcileDestinationChange,
  type DestinationChange,
  type NamedPrintDestination,
  type PrintingConfiguration,
} from "../services/printing-destination-bindings.service";

const afterChange =
  "En el agente nuevo, pulsa Actualizar destinos. Si conserva un conflicto anterior, pulsa Descartar selección y revisar y vuelve a actualizar. Comprueba la asignación antes de activar la impresión.";
type Props = {
  session: AuthSession;
  location: PrintingLocation;
  zone: string;
  revision: number;
  onChanged: () => void;
};

export function PrintingDestinationBindingsPanel({
  session,
  location,
  zone,
  revision,
  onChanged,
}: Props) {
  const [expanded, setExpanded] = useState(true);
  const contentId = useId();
  const loader = useCallback(
    (signal: AbortSignal) =>
      getPrintingDestinations(session, location.id, signal),
    [session, location.id]
  );
  const resource = useCashResource(loader, {
    keepPreviousData: true,
    scopeKey: printingEquipmentScope(session) + ":" + location.id,
  });
  const lastRevision = useRef(revision);
  const reload = resource.reload;
  useEffect(() => {
    if (lastRevision.current !== revision) {
      lastRevision.current = revision;
      reload();
    }
  }, [revision, reload]);
  const canManage = hasPermission(session, "print.settings.manage");
  if (!canManage)
    return (
      <Card>
        <h3 className="text-lg font-semibold text-heading">
          Dónde imprime cada documento
        </h3>
        <p className="mt-2 text-sm text-muted">
          No tienes permiso para consultar o cambiar los destinos de
          impresión.
        </p>
      </Card>
    );
  return (
    <Card
      className="space-y-4"
      aria-label="Dónde imprime cada documento"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-heading">
            <Printer size={20} className="text-accent" aria-hidden />
            Dónde imprime cada documento
          </h3>
          <p className="text-sm text-muted">
            Asigna una impresora a Caja y a cada área de preparación.
            Puedes trasladar un destino cuando cambies de computador.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => setExpanded((value) => !value)}
        >
          <ChevronDown size={16} aria-hidden className={expanded ? "rotate-180" : ""} />
          {expanded ? "Ocultar destinos" : "Mostrar destinos"}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={resource.loading}
          onClick={resource.reload}
        >
          <RefreshCw size={16} aria-hidden />
          Actualizar destinos
        </Button>
        </div>
      </header>
      <div id={contentId} hidden={!expanded} className="space-y-4">
      {resource.loading && (
        <p role="status" className="text-sm text-muted">
          Consultando asignaciones…
        </p>
      )}
      {resource.error && (
        <Alert>
          {resource.error}
          <p className="mt-2">
            Si el servidor no devuelve impresoras, asignaciones y
            destinos con sus propietarios, el backend debe completar
            esa información antes de permitir cambios.
          </p>
        </Alert>
      )}
      {resource.data && (
        <div className="space-y-3">
          {resource.data.destinations.map((destination) => (
            <DestinationRow
              key={destinationIdentity(destination)}
              session={session}
              destination={destination}
              configuration={resource.data!}
              zone={zone}
              disabled={resource.loading || !!resource.error}
              onConfiguration={(configuration, changed) => {
                resource.replaceData(configuration);
                if (changed) onChanged();
              }}
            />
          ))}
        </div>
      )}
      {resource.data && !resource.data.destinations.length && (
        <p className="text-sm text-muted">
          No hay destinos de impresión disponibles en esta sede.
        </p>
      )}
      <p className="rounded-xl border border-outline bg-background p-4 text-sm text-muted">
        Una impresora puede atender varios destinos. Los documentos ya
        creados siguen asociados a su trabajo original y necesitan
        revisión separada si pertenecen al equipo anterior. Cambiar
        una asignación no imprime ni recupera automáticamente esos
        documentos.
      </p>
      </div>
    </Card>
  );
}

function assignmentLabel(
  configuration: PrintingConfiguration,
  destination: NamedPrintDestination
) {
  const assignment = destinationAssignment(
    configuration,
    destination
  );
  if (!assignment.binding) return "Sin asignar";
  return `${assignment.agent?.name ?? "Equipo no identificado"} / ${assignment.printer?.name ?? "Impresora no identificada"}`;
}

function DestinationRow({
  session,
  destination,
  configuration,
  zone,
  disabled,
  onConfiguration,
}: {
  session: AuthSession;
  destination: NamedPrintDestination;
  configuration: PrintingConfiguration;
  zone: string;
  disabled: boolean;
  onConfiguration: (
    configuration: PrintingConfiguration,
    changed: boolean
  ) => void;
}) {
  const id = useId();
  const assignment = destinationAssignment(
    configuration,
    destination
  );
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const [selectedLabel, setSelectedLabel] = useState("");
  const [original, setOriginal] = useState({
    printerId: assignment.printerId,
    label: assignmentLabel(configuration, destination),
  });
  const [phase, setPhase] = useState<
    | "SELECT"
    | "REVIEW"
    | "PENDING"
    | "CONFLICT"
    | "FAILED"
    | "CONFIRMED"
  >("SELECT");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (phase !== "CONFIRMED") return;
    const timer = window.setTimeout(() => {
      setMessage("");
      setPhase("SELECT");
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [phase, message]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const options = availableDestinationPrinters(configuration);
  const printer = options.find((value) => value.id === selected);
  const change: DestinationChange = {
    destination: cleanPrintDestination(destination),
    printerId: selected,
    beforePrinterId: original.printerId,
  };
  const start = () => {
    if (phase !== "PENDING") {
      setOriginal({
        printerId: assignment.printerId,
        label: assignmentLabel(configuration, destination),
      });
      setSelected("");
      setSelectedLabel("");
      setMessage("");
      setPhase("SELECT");
    }
    setOpen(true);
  };
  const reviewAgain = () => {
    setOriginal({
      printerId: assignment.printerId,
      label: assignmentLabel(configuration, destination),
    });
    setMessage("");
    setPhase("SELECT");
  };
  async function save(checkOnly = false) {
    if (
      lock.current ||
      !hasPermission(session, "print.settings.manage")
    )
      return;
    lock.current = true;
    setBusy(true);
    try {
      const result = checkOnly
        ? await reconcileDestinationChange(
            session,
            configuration.locationId,
            change
          )
        : await changePrintingDestination(
            session,
            configuration.locationId,
            change
          );
      if (!mounted.current) return;
      if (result.configuration)
        onConfiguration(
          result.configuration,
          result.status === "CONFIRMED"
        );
      setMessage(result.message);
      setPhase(
        result.status === "UNAVAILABLE" ? "CONFLICT" : result.status
      );
      if (result.status === "CONFIRMED") setOpen(false);
    } catch (cause) {
      if (mounted.current) {
        setMessage(
          cause instanceof Error
            ? cause.message
            : "No se pudo comprobar la configuración. Conservamos tu selección."
        );
        setPhase("FAILED");
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <section
      className="rounded-xl border border-outline p-4"
      aria-label={destination.name}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h4 className="font-semibold text-heading">
            {destination.name}
          </h4>
          {assignment.binding ? (
            <>
              <p className="break-words text-sm text-heading">
                {assignmentLabel(configuration, destination)}
              </p>
              <div className="flex flex-wrap gap-3 text-xs text-muted">
                {assignment.agent && (
                  <span>
                    Equipo:{" "}
                    {assignment.agent.revokedAt
                      ? "Acceso retirado"
                      : "Registrado"}
                  </span>
                )}
                {assignment.printer && (
                  <span>
                    Impresora:{" "}
                    {assignment.printer.isActive
                      ? "Activa"
                      : "Inactiva"}
                  </span>
                )}
              </div>
              {assignment.agent?.lastSeenAt && (
                <p className="text-xs text-muted">
                  Última comunicación registrada:{" "}
                  {cashDate(assignment.agent.lastSeenAt, zone)}.
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-muted">Sin asignar</p>
          )}
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={
            busy ||
            (disabled && phase !== "PENDING") ||
            assignment.ownerUnknown
          }
          onClick={start}
        >
          {phase === "PENDING"
            ? "Consultar cambio"
            : assignment.binding
              ? "Cambiar impresora"
              : "Asignar impresora"}
        </Button>
      </div>
      {assignment.agent?.revokedAt && (
        <p className="mt-3 text-sm text-accent">
          El equipo anterior tiene el acceso retirado. Asigna este
          destino a un equipo autorizado.
        </p>
      )}
      {assignment.ownerUnknown && (
        <Alert className="mt-3">
          Hay una asignación existente, pero el backend no devolvió
          información suficiente para identificar su propietario.
          Requiere completar la configuración del servidor; no se
          considera un destino sin asignar.
        </Alert>
      )}
      {phase === "PENDING" && (
        <p role="status" className="mt-3 text-sm text-heading">
          Cambio pendiente de comprobar. Usa Consultar cambio para
          revisar la solicitud original.
        </p>
      )}
      {phase === "CONFIRMED" && (
        <Alert variant="success" className="mt-3">
          <p>{message}</p>
          <p className="mt-2">{afterChange}</p>
        </Alert>
      )}
      {open && (
        <BottomSheet
          id={id}
          open
          variant="modal"
          title={
            phase === "PENDING"
              ? "Comprobar cambio de impresora"
              : "Cambiar destino de impresión"
          }
          busy={busy}
          onClose={() => setOpen(false)}
          className="!w-[calc(100%_-_1rem)] !max-w-2xl"
        >
          <div className="space-y-5">
            <p className="font-semibold text-heading">
              Destino: {destination.name}
            </p>
            {phase === "SELECT" && (
              <>
                <SelectField
                  label="Impresora de destino"
                  value={selected}
                  placeholder="Selecciona una impresora"
                  options={options.map((value) => ({
                    value: value.id,
                    label: `${value.name} — ${configuration.agents.find((owner) => owner.id === value.agentId)!.name}`,
                  }))}
                  onValueChange={(value) => {
                    setSelected(value);
                    const target = options.find(
                      (printer) => printer.id === value
                    );
                    setSelectedLabel(
                      target
                        ? `${configuration.agents.find((owner) => owner.id === target.agentId)!.name} / ${target.name}`
                        : ""
                    );
                  }}
                  disabled={busy}
                />
                {!options.length && (
                  <Alert>
                    No hay impresoras disponibles en esta sede.
                    Instala y registra una impresora en un equipo
                    autorizado desde Sazora Print Agent y actualiza
                    los destinos.
                  </Alert>
                )}
              </>
            )}
            <dl className="grid gap-3 rounded-xl border border-outline bg-background p-4 text-sm">
              <div>
                <dt className="text-muted">Antes</dt>
                <dd className="mt-1 break-words text-heading">
                  {original.label}
                </dd>
              </div>
              <ArrowRight
                size={18}
                className="text-accent"
                aria-hidden
              />
              <div>
                <dt className="text-muted">Después</dt>
                <dd className="mt-1 break-words text-heading">
                  {selectedLabel ||
                    "Selecciona una impresora disponible"}
                </dd>
              </div>
            </dl>
            <p className="text-sm text-heading">
              Los nuevos trabajos de este destino usarán la impresora
              seleccionada. Los documentos ya creados no se trasladan
              automáticamente.
            </p>
            <p className="text-sm text-muted">
              Antes del traslado, pausa la impresión en los agentes
              involucrados desde Sazora Print Agent. Coordina el
              cambio si hay otro administrador trabajando en esta
              sede.
            </p>
            {message && (
              <Alert>
                {message}
                {phase === "CONFLICT" && (
                  <p className="mt-2">
                    Asignación actual:{" "}
                    {assignmentLabel(configuration, destination)}.
                  </p>
                )}
              </Alert>
            )}
            <div className="flex flex-wrap justify-end gap-3">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                {phase === "PENDING" ? "Cerrar" : "Cancelar"}
              </Button>
              {phase === "SELECT" ? (
                <Button
                  disabled={
                    busy ||
                    !printer ||
                    selected === original.printerId ||
                    disabled
                  }
                  onClick={() => setPhase("REVIEW")}
                >
                  Revisar cambio
                </Button>
              ) : phase === "REVIEW" ? (
                <Button
                  loading={busy}
                  disabled={disabled || !printer}
                  onClick={() => void save()}
                >
                  Confirmar cambio
                </Button>
              ) : phase === "PENDING" ? (
                <Button
                  loading={busy}
                  onClick={() => void save(true)}
                >
                  Comprobar cambio
                </Button>
              ) : (
                <Button disabled={busy} onClick={reviewAgain}>
                  Revisar selección
                </Button>
              )}
            </div>
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
