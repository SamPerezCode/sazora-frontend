import { Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Download, Laptop, Link2, RefreshCw, ShieldOff } from "lucide-react";
import { API_BASE_URL, PRINT_AGENT_DOWNLOAD_URL } from "../../../config/env";
import { useAppShell } from "../../../app/layout/shell-context";
import { Alert } from "../../../components/feedback/Alert";
import { TextField } from "../../../components/forms/TextField";
import { SelectField } from "../../../components/forms/SelectField";
import { Checkbox } from "../../../components/forms/Checkbox";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { PrintingDestinationBindingsPanel } from "./PrintingDestinationBindingsPanel";
import { canAccessLocation, hasPermission } from "../../auth/utils/permissions";
import type { AuthSession } from "../../auth/types/auth.types";
import { cashDate } from "../../cash/utils/cash-format";
import { useCashResource } from "../../cash/hooks/useCashResource";
import {
  agentDownloadUrl, copyAgentField, createAgentPairing, getPrintingEquipment, getPrintingEquipmentLocations,
  isPairingUncertain, pairingErrorMessage, pairingInputSchema, pairingSecondsLeft,
  pairingTimeLabel, printingLocations, printingServerOrigin, revokePrintingEquipment,
  printingEquipmentScope,
  type AgentPairing, type PrintingEquipment, type PrintingLocation,
} from "../services/printing-equipment.service";

type Location = PrintingLocation;

export function PrintingEquipmentPanel() {
  const { session } = useAppShell();
  return <EquipmentSession key={printingEquipmentScope(session)} />;
}

function EquipmentSession() {
  const { session, settings } = useAppShell();
  const loadLocations = useCallback((signal: AbortSignal) => getPrintingEquipmentLocations(session, signal), [session]);
  // Revalidating the session must not temporarily remove the selected sede
  // and unmount the dialog containing its still-valid temporary code.
  const locationResource = useCashResource(loadLocations, {
    keepPreviousData: true,
    scopeKey: printingEquipmentScope(session),
  });
  const locations = (locationResource.data ?? []).filter((value) => canAccessLocation(session, value.id));
  const [locationId, setLocationId] = useState(() => {
    const preferred = session.authorization.locationAccess.defaultLocationId;
    return printingLocations(session).find((location) => location.id === preferred)?.id ?? "";
  });
  const [connecting, setConnecting] = useState(false);
  const [configurationRevision, setConfigurationRevision] = useState(0);
  const refreshConfiguration = useCallback(() => setConfigurationRevision(value => value + 1), []);
  const location = locations.find((value) => value.id === locationId) ??
    locations.find((value) => value.id === session.authorization.locationAccess.defaultLocationId) ?? locations[0];
  const canManage = hasPermission(session, "print.agents.manage");
  const canRead = hasPermission(session, "print.settings.manage");
  const server = printingServerOrigin(API_BASE_URL);
  const download = agentDownloadUrl(PRINT_AGENT_DOWNLOAD_URL);
  const zone = settings.data?.timezone ?? "America/Bogota";

  return <section className="space-y-5" aria-label="Equipos de impresión">
    <Card key="equipment-settings" className="space-y-5">
      <header className="space-y-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-heading"><Laptop size={20} className="text-accent" aria-hidden="true" />Equipos de impresión</h2>
        <p className="text-sm text-muted">Conecta el computador que enviará las comandas y comprobantes a las impresoras de esta sede.</p>
      </header>
      {locationResource.loading && !locationResource.data ? <p role="status">Cargando sedes autorizadas…</p>
        : locationResource.error ? <Alert><p>{locationResource.error}</p><Button variant="secondary" className="mt-3" onClick={locationResource.reload}>Reintentar consulta de sedes</Button></Alert>
        : locations.length ? <SelectField label="Sede" value={location?.id ?? ""}
        options={locations.map((value) => ({ value: value.id, label: `${value.name} · ${value.code}` }))}
        onValueChange={(value) => {
          if (!locations.some((item) => item.id === value)) return;
          setConnecting(false); setLocationId(value);
        }} /> : <Alert>No hay sedes de venta disponibles en tu sesión. Actualiza tu sesión o solicita acceso a una sede habilitada.</Alert>}
      <p className="rounded-xl border border-outline bg-background p-4 text-sm text-muted">
        Instala y registra las impresoras desde Sazora Print Agent. Aquí puedes revisar y cambiar los destinos de impresión de tu sede.
      </p>
      {!server && <Alert>No se puede determinar una dirección HTTPS válida para el agente. Solicita al administrador revisar la configuración de la API antes de generar un código.</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button disabled={!canManage || !location || !server} onClick={() => setConnecting(true)}>
          <Link2 size={17} aria-hidden="true" />Conectar un computador
        </Button>
        {download && (
          <a
            className="ui-button"
            data-variant="secondary"
            data-size="md"
            href={download}
            download
          >
            <Download size={17} aria-hidden="true" />
            Descargar agente para Windows
          </a>
        )}
      </div>
      {!canManage && <p className="text-sm text-muted">No tienes permiso para conectar o retirar computadores. Un administrador con acceso a la gestión de equipos puede hacerlo.</p>}
      {!download && <p className="text-sm text-muted">El instalador de Windows aún no está disponible para descargar desde aquí. Solicítalo al administrador e instálalo en el computador que usarás para imprimir.</p>}
      <details className="text-sm text-muted">
        <summary className="cursor-pointer font-semibold text-heading">Datos para soporte</summary>
        <dl className="mt-3 space-y-2 break-all">
          <div><dt>Configuración del servidor</dt><dd>{server ?? "Revisar VITE_API_BASE_URL: debe apuntar a una API HTTPS."}</dd></div>
          {!download && <div><dt>Distribución del agente</dt><dd>{PRINT_AGENT_DOWNLOAD_URL ? "VITE_PRINT_AGENT_DOWNLOAD_URL no contiene una URL HTTPS válida." : "Falta configurar VITE_PRINT_AGENT_DOWNLOAD_URL con la URL real del instalador."}</dd></div>}
          {location && <div><dt>Identificador de sede</dt><dd>{location.id}</dd></div>}
        </dl>
      </details>
    </Card>

    <div key="registered-equipment" data-print-equipment-list>
      {location && (canRead ? <EquipmentList key={location.id} session={session} location={location} zone={zone} revision={configurationRevision} onChanged={refreshConfiguration} />
        : <Card className="space-y-2"><h3 className="font-semibold text-heading">Equipos registrados</h3>
          <p className="text-sm text-muted">No tienes permiso para consultar la configuración de impresión. Este permiso es independiente del permiso para generar códigos de conexión.</p></Card>)}
    </div>

    <div key="destination-bindings" data-print-destination-bindings>
      {location && canRead && <PrintingDestinationBindingsPanel key={location.id} session={session} location={location} zone={zone} revision={configurationRevision} onChanged={refreshConfiguration} />}
    </div>

    <Fragment key="connection-dialog">
      {connecting && location && server && canManage && <PairingForm key={location.id}
        session={session} location={location} server={server} zone={zone} onClose={() => setConnecting(false)} />}
    </Fragment>
  </section>;
}

function PairingForm({ session, location, server, zone, onClose }: {
  session: AuthSession; location: Location; server: string; zone: string; onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [generated, setGenerated] = useState<{ pairing: AgentPairing; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [checked, setChecked] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function generate() {
    if (lock.current || (uncertain && !checked)) return;
    const parsed = pairingInputSchema.safeParse({ locationId: location.id, name });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    lock.current = true; setBusy(true); setError(""); setGenerated(null); setChecked(false);
    try {
      const pairing = await createAgentPairing(session, parsed.data);
      if (mounted.current) { setGenerated({ pairing, name: parsed.data.name }); setUncertain(false); }
    } catch (cause) {
      if (mounted.current) { setError(pairingErrorMessage(cause)); setUncertain(isPairingUncertain(cause)); }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <BottomSheet id={id} open variant="modal" title="Conectar un computador"
    titleIcon={<Laptop size={20} className="mr-2 text-accent" aria-hidden="true" />} busy={busy}
    onClose={onClose} className="!w-[calc(100%_-_1rem)] !max-w-2xl">
    {generated ? <PairingGuide pairing={generated.pairing} name={generated.name} locationName={location.name}
      server={server} zone={zone} busy={busy} onGenerate={() => void generate()} />
      : <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); void generate(); }}>
        <TextField label="Sede seleccionada" value={location.name} readOnly />
        <TextField label="Nombre del computador" placeholder="Ej. Caja principal o Computador Barra"
          value={name} maxLength={120} required disabled={busy || uncertain}
          autoComplete="off" data-dialog-initial-focus onChange={(event) => setName(event.target.value)} />
        {error && <Alert>{error}</Alert>}
        {uncertain && <Checkbox checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)}
          label="Ya comprobé el resultado en el agente o con soporte y necesito generar otro código." />}
        <p className="text-sm text-muted">El código conecta un computador con esta sede. No es una contraseña.</p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cerrar</Button>
          <Button type="submit" loading={busy} loadingText="Generando código…" disabled={busy || (uncertain && !checked) || !name.trim()}>
            {uncertain ? "Generar otro código" : "Generar código de conexión"}
          </Button>
        </div>
      </form>}
    {generated && <div className="mt-5 flex justify-end"><Button variant="secondary" onClick={onClose}>Cerrar</Button></div>}
  </BottomSheet>;
}

export function PairingGuide({ pairing, name, locationName, server, zone, busy, onGenerate }: {
  pairing: AgentPairing; name: string; locationName: string; server: string; zone: string;
  busy: boolean; onGenerate: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const [copied, setCopied] = useState("");
  const [copyError, setCopyError] = useState("");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      mounted.current = false; window.clearInterval(timer);
      window.removeEventListener("focus", update); document.removeEventListener("visibilitychange", update);
    };
  }, [pairing.expiresAt]);
  const seconds = pairingSecondsLeft(pairing.expiresAt, now);
  const expired = seconds === 0;
  async function copy(label: string, value: string, temporary = false) {
    setCopied(""); setCopyError("");
    try {
      await copyAgentField(value, temporary ? pairing.expiresAt : undefined);
      if (mounted.current) setCopied(label);
    } catch {
      if (mounted.current) setCopyError(temporary && pairingSecondsLeft(pairing.expiresAt) === 0
        ? "El código está vencido. Genera otro código para continuar."
        : "No se pudo copiar. Selecciona el campo y cópialo manualmente.");
    }
  }
  const fields = [
    { label: "Dirección del servidor", value: server, temporary: false },
    { label: "Nombre del computador", value: name, temporary: false },
    { label: "Código temporal", value: pairing.enrollmentCode, temporary: true },
  ];
  return <div className="space-y-5" data-private="true">
    <header className="space-y-2">
      <h3 className="text-lg font-semibold text-heading">Copia estos datos en Sazora Print Agent</h3>
      <p className="text-sm text-muted">Sede: {locationName}. El computador se registrará cuando completes el emparejamiento en el agente.</p>
    </header>
    <div className="rounded-xl border border-outline bg-background p-4">
      <p role="status" className="font-semibold text-heading">{expired ? "Código vencido" : "Código temporal disponible"}</p>
      {!expired && <p role="timer" aria-live="off" className="mt-1 text-sm text-muted">Vence en {pairingTimeLabel(seconds)} · {cashDate(pairing.expiresAt, zone)}</p>}
      {expired && <Button className="mt-3" loading={busy} onClick={onGenerate}>Generar otro código</Button>}
    </div>
    {fields.map((field) => <div key={field.label} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
      <TextField label={field.label} value={field.value} readOnly autoComplete="off" spellCheck={false}
        className={field.temporary ? "font-mono" : ""} />
      <Button variant="secondary" disabled={busy || (field.temporary && expired)}
        aria-label={`Copiar ${field.label.toLowerCase()}`} onClick={() => void copy(field.label, field.value, field.temporary)}>
        {copied === field.label ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        {copied === field.label ? "Copiado" : "Copiar"}
      </Button>
    </div>)}
    {copied && <p role="status" className="text-sm text-heading">{copied}: copiado.</p>}
    {copyError && <Alert>{copyError}</Alert>}
    <ol className="list-decimal space-y-2 pl-5 text-sm text-heading">
      <li>Abre el agente instalado en ese computador.</li>
      <li>Entra en <strong>Conexión</strong>.</li>
      <li>Pega estos tres valores y pulsa <strong>Emparejar equipo</strong>.</li>
      <li>Configura las impresoras y sus destinos.</li>
      <li>Ve a <strong>Inicio</strong> y activa la impresión.</li>
    </ol>
    <p className="text-sm text-muted">El código conecta un computador con esta sede. No es una contraseña. Generarlo no conecta el equipo ni crea trabajos de impresión.</p>
    <details className="text-sm text-muted"><summary className="cursor-pointer font-semibold text-heading">Datos para soporte</summary>
      <p className="mt-2 break-all">Registro de conexión: {pairing.pairingId}</p>
      <p>No incluyas el código temporal en capturas o reportes de soporte.</p>
    </details>
  </div>;
}

function EquipmentList({ session, location, zone, revision, onChanged }: { session: AuthSession; location: Location; zone: string; revision: number; onChanged: () => void }) {
  const dialogId = useId();
  const load = useCallback((signal: AbortSignal) => getPrintingEquipment(session, location.id, signal), [session, location.id]);
  const resource = useCashResource(load, {
    keepPreviousData: true,
    scopeKey: printingEquipmentScope(session) + ":" + location.id,
  });
  const lastRevision = useRef(revision);
  const reload = resource.reload;
  useEffect(() => { if (lastRevision.current !== revision) { lastRevision.current = revision; reload(); } }, [revision, reload]);
  const [target, setTarget] = useState<PrintingEquipment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const registeredAgents = resource.data?.filter((agent) => !agent.revokedAt);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const canManage = hasPermission(session, "print.agents.manage");
  async function revoke() {
    if (!target || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      await revokePrintingEquipment(session, location.id, target.id);
      if (mounted.current) { setTarget(null); setNotice(`Se retiró el acceso de ${target.name}.`); onChanged(); }
    } catch {
      if (mounted.current) setError("No pudimos confirmar la retirada de acceso. Cierra esta ventana y actualiza el listado antes de volver a intentarlo.");
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <Card className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-lg font-semibold text-heading">Equipos registrados</h3>
      <Button size="sm" variant="secondary" disabled={resource.loading || busy} onClick={resource.reload}>
        <RefreshCw size={16} aria-hidden="true" />Actualizar
      </Button>
    </header>
    <p className="text-sm text-muted">Un equipo registrado no implica que esté conectado ahora ni que tenga activa la impresión automática.</p>
    {notice && <Alert variant="success">{notice}</Alert>}
    {resource.loading && <p role="status" className="text-sm text-muted">Consultando equipos…</p>}
    {resource.error && <Alert>{resource.error}</Alert>}
    {!resource.loading && !resource.error && registeredAgents?.length === 0 && <p className="rounded-xl border border-outline bg-background p-4 text-sm text-muted">No hay equipos con acceso vigente en esta sede. Usa «Conectar un computador» para comenzar.</p>}
    {registeredAgents && <EquipmentRows agents={registeredAgents} locationName={location.name} zone={zone}
      canManage={canManage} disabled={busy || resource.loading || !!resource.error}
      onRevoke={(agent) => { setError(""); setNotice(""); setTarget(agent); }} />}
    {target && <BottomSheet id={dialogId} open variant="modal" title="Retirar acceso del computador" busy={busy} onClose={() => setTarget(null)}>
      <div className="space-y-4">
        <p>¿Retirar el acceso de <strong>{target.name}</strong> en <strong>{location.name}</strong>?</p>
        <p className="text-sm text-muted">Este computador perderá autorización para procesar nuevos trabajos. No se desinstalan el agente ni las impresoras de Windows. Para volver a usarlo necesitarás emparejarlo nuevamente.</p>
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => setTarget(null)}>Volver</Button>
          <Button variant="danger" loading={busy} disabled={!!error} onClick={() => void revoke()}>Retirar acceso</Button>
        </div>
      </div>
    </BottomSheet>}
  </Card>;
}

export function EquipmentRows({ agents, locationName, zone, canManage, disabled, onRevoke }: {
  agents: readonly PrintingEquipment[]; locationName: string; zone: string; canManage: boolean;
  disabled: boolean; onRevoke: (agent: PrintingEquipment) => void;
}) {
  return <ul className="space-y-3" aria-label="Equipos registrados en la sede">{agents.map((agent) => <li key={agent.id} className="rounded-xl border border-outline p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h4 className="flex items-center gap-2 break-words font-semibold text-heading"><Laptop size={18} className="shrink-0 text-accent" aria-hidden="true" />{agent.name}</h4>
        <p className="text-sm text-muted">{locationName}</p>
        <p className="text-sm text-heading">{agent.revokedAt ? "Acceso retirado" : "Registrado"}</p>
      </div>
      {canManage && !agent.revokedAt && <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onRevoke(agent)}>
        <ShieldOff size={16} aria-hidden="true" />Retirar acceso
      </Button>}
    </div>
    <p className="mt-3 text-sm text-muted">{agent.lastSeenAt
      ? `Última comunicación registrada: ${cashDate(agent.lastSeenAt, zone)}.`
      : "Aún no hay una comunicación registrada del agente."}</p>
    {agent.revokedAt && <p className="text-sm text-muted">Acceso retirado el {cashDate(agent.revokedAt, zone)}.</p>}
    <details className="mt-3 text-sm text-muted"><summary className="cursor-pointer font-semibold text-heading">Datos para soporte</summary>
      <dl className="mt-2 space-y-1 break-all">
        <div><dt>Equipo</dt><dd>{agent.id}</dd></div>
        <div><dt>Instalación</dt><dd>{agent.installationId}</dd></div>
        <div><dt>Sede</dt><dd>{agent.locationId}</dd></div>
        <div><dt>Registrado el</dt><dd>{cashDate(agent.createdAt, zone)}</dd></div>
      </dl>
    </details>
  </li>)}</ul>;
}
