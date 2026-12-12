import {
  Boxes,
  ChartNoAxesCombined,
  ReceiptText,
  History,
  Factory,
  SlidersHorizontal,
  ClipboardCheck,
} from "lucide-react";
import type { AuthSession } from "../../auth/types/auth.types";
import { hasGlobalLocationAccess } from "../../auth/utils/permissions";
import { canOpenInventoryTab } from "../utils/inventory-access";
import { Choice } from "./InventoryLocationUI";

const tabs = [
  { id: "summary", label: "Resumen", Icon: ChartNoAxesCombined },
  { id: "stock", label: "Existencias", Icon: Boxes },
  { id: "assets", label: "Maquinaria y equipos", Icon: Factory },
  { id: "purchases", label: "Compras", Icon: ReceiptText },
  { id: "movements", label: "Movimientos", Icon: History },
  { id: "production", label: "Producción", Icon: Factory },
  { id: "kardex", label: "Kardex y costos", Icon: SlidersHorizontal },
  {
    id: "reconciliation",
    label: "Auditoría de inventario",
    Icon: ClipboardCheck,
  },
];

export function InventoryWorkspaceNavigation({
  session,
  active,
  onSelect,
}: {
  session: AuthSession;
  active: string;
  onSelect: (tab: string) => void;
}) {
  return (
    <nav
      aria-label="Secciones de inventario"
      className="flex min-w-0 max-w-full gap-1 overflow-x-auto border-b border-outline pb-2"
    >
      {tabs
        .filter((tab) => canOpenInventoryTab(session, tab.id))
        .map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            aria-current={active === id ? "page" : undefined}
            className={
              "flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 text-[12px] sm:text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent " +
              (active === id
                ? "bg-accent/10 text-accent"
                : "text-muted hover:bg-secondary")
            }
          >
            <Icon size={16} aria-hidden />
            {label}
          </button>
        ))}
    </nav>
  );
}

export function InventoryWorkspaceHeader({
  session,
  active,
  locationId,
  locations,
  loading = false,
  onLocationChange,
  onTabChange,
}: {
  session: AuthSession;
  active: string;
  locationId: string;
  locations: readonly { id: string; name: string; code: string }[];
  loading?: boolean;
  onLocationChange: (id: string) => void;
  onTabChange: (tab: string) => void;
}) {
  const global = hasGlobalLocationAccess(session);
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-muted">INVENTARIO</p>
          <h2 className="text-[20px] leading-7 font-bold sm:text-[24px]">
            {tabs.find((tab) => tab.id === active)?.label}
          </h2>
        </div>
        <div className="w-full min-w-0 sm:w-[360px]">
          <Choice
            label="Ubicación"
            value={active === "reconciliation" ? "" : locationId}
            disabled={loading || active === "reconciliation"}
            onValueChange={(id) => {
              if (!id && !global) return;
              if (
                id &&
                !locations.some((location) => location.id === id)
              )
                return;
              onLocationChange(id);
            }}
            options={[
              ...(global
                ? [{ value: "", label: "Todas las ubicaciones" }]
                : []),
              ...locations.map((location) => ({
                value: location.id,
                label: location.name + " · " + location.code,
              })),
            ]}
          />
        </div>
      </div>
      <InventoryWorkspaceNavigation
        session={session}
        active={active}
        onSelect={onTabChange}
      />
    </>
  );
}
