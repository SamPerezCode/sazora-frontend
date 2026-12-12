import { useSearchParams } from "react-router";
import {
  Building2,
  ChefHat,
  CreditCard,
  MapPin,
  Laptop,
  Palette,
  Printer,
  Scale,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { SelectField } from "../../../components/forms/SelectField";
import { DiningTableIcon } from "../../../components/ui/DiningTableIcon";
import { useAppShell } from "../../../app/layout/shell-context";
import { PreparationAreasPanel } from "../../preparation-areas/components/PreparationAreasPanel";
import { RestaurantTablesPanel } from "../../restaurant-tables/components/RestaurantTablesPanel";
import { EmployeesPanel } from "../../employees/components/EmployeesPanel";
import { OrganizationFiscalPanel } from "../components/OrganizationFiscalPanel";
import { LocationsPanel } from "../components/LocationsPanel";
import { BusinessSettingsPage } from "./BusinessSettingsPage";
import { KitchenWorkflowPanel } from "../../kitchen-flow/KitchenWorkflowPanel";
import { PaymentMethodsPanel } from "../../payment-methods/components/PaymentMethodsPanel";
import { hasPermission } from "../../auth/utils/permissions";
import { TaxClassesPanel } from "../../taxes/components/TaxClassesPanel";
import { PrintingEquipmentPanel } from "../../printing/components/PrintingEquipmentPanel";

const sections = [
  {
    id: "information",
    label: "Perfil público",
    group: "Organización",
    icon: Building2,
  },
  {
    id: "brand",
    label: "Marca y colores",
    group: "Organización",
    icon: Palette,
  },
  {
    id: "fiscal",
    label: "Información legal y fiscal",
    group: "Organización",
    icon: Scale,
  },
  {
    id: "taxes",
    label: "Impuestos",
    group: "Organización",
    icon: Scale,
  },
  {
    id: "locations",
    label: "Sedes y planta",
    group: "Organización",
    icon: MapPin,
  },
  {
    id: "payment-methods",
    label: "Formas de pago",
    group: "Operación",
    icon: CreditCard,
  },
  {
    id: "ticket",
    label: "Comanda de cocina",
    group: "Operación",
    icon: Printer,
  },
  {
    id: "printing-equipment",
    label: "Equipos de impresión",
    group: "Operación",
    icon: Laptop,
  },
  {
    id: "menu",
    label: "Menú público",
    group: "Operación",
    icon: UtensilsCrossed,
  },
  {
    id: "tables",
    label: "Mesas",
    group: "Operación",
    icon: DiningTableIcon,
  },
  {
    id: "areas",
    label: "Áreas de preparación",
    group: "Operación",
    icon: ChefHat,
  },
  {
    id: "employees",
    label: "Empleados y roles",
    group: "Equipo",
    icon: Users,
  },
] as const;

export function ConfigurationPage() {
  const { session } = useAppShell();
  const [params, setParams] = useSearchParams();

  const availableSections = sections.filter((section) => {
    if (section.id === "taxes") {
      return hasPermission(session, "taxes.read");
    }

    if (section.id === "payment-methods") {
      return hasPermission(session, "business.settings.read");
    }

    return true;
  });

  const active =
    availableSections.find(
      (section) => section.id === params.get("section")
    ) ?? sections[0];

  const scope =
    session.business.id +
    ":" +
    session.membership.id +
    (active.id === "printing-equipment"
      ? ""
      : ":" + session.accessToken);

  function select(value: string) {
    if (
      value === active.id ||
      !availableSections.some((section) => section.id === value)
    ) {
      return;
    }

    setParams({ section: value });
  }

  return (
    <div className="configuration">
      <div className="configuration-mobile configuration-card">
        <SelectField
          label="Sección de configuración"
          hideLabel
          value={active.id}
          options={availableSections.map((section) => ({
            value: section.id,
            label: section.label,
            group: section.group,
          }))}
          onValueChange={select}
        />
      </div>

      <nav
        className="configuration-nav configuration-card"
        aria-label="Configuración"
      >
        {["Organización", "Operación", "Equipo"].map((group) => (
          <div key={group}>
            <h2>{group}</h2>

            {availableSections
              .filter((section) => section.group === group)
              .map((section) => (
                <button
                  type="button"
                  key={section.id}
                  aria-current={
                    active.id === section.id ? "page" : undefined
                  }
                  onClick={() => select(section.id)}
                >
                  <section.icon size={17} aria-hidden="true" />
                  {section.label}
                </button>
              ))}
          </div>
        ))}
      </nav>

      <div
        className={
          active.group === "Operación" &&
          active.id !== "areas" &&
          active.id !== "tables" &&
          active.id !== "ticket" &&
          active.id !== "printing-equipment" &&
          active.id !== "payment-methods"
            ? "configuration-content w-full md:max-w-4xl"
            : "configuration-content"
        }
        key={scope + ":" + active.id}
      >
        {active.id === "fiscal" ? (
          <OrganizationFiscalPanel />
        ) : active.id === "taxes" ? (
          <TaxClassesPanel />
        ) : active.id === "locations" ? (
          <LocationsPanel />
        ) : active.id === "payment-methods" ? (
          <PaymentMethodsPanel />
        ) : active.id === "tables" ? (
          <RestaurantTablesPanel />
        ) : active.id === "areas" ? (
          <PreparationAreasPanel />
        ) : active.id === "employees" ? (
          <EmployeesPanel />
        ) : active.id === "printing-equipment" ? (
          <PrintingEquipmentPanel />
        ) : active.id === "ticket" ? (
          <>
            <KitchenWorkflowPanel />
            <BusinessSettingsPage section="ticket" />
          </>
        ) : (
          <BusinessSettingsPage section={active.id} />
        )}
      </div>
    </div>
  );
}
