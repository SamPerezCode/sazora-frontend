import type { CSSProperties } from "react";

import { BottomSheet } from "../../../components/layout/BottomSheet";
import { SelectField } from "../../../components/forms/SelectField";
import type { PublicLocation } from "../schemas/public-menu.schema";

export function LocationDialog({
  locations,
  selectedId,
  theme,
  onSelect,
  onClose,
}: {
  locations: PublicLocation[];
  selectedId: string;
  theme: CSSProperties;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      id="pm-location-dialog"
      open
      variant="modal"
      className="pm-dialog pm-dialog--location"
      title="Cambiar ubicación"
      onClose={onClose}
    >
      <div className="pm-dialog-content pm-stack">
        <p className="pm-muted">
          Selecciona el punto de venta de tu pedido. La disponibilidad
          puede variar entre ubicaciones.
        </p>

        <SelectField
          id="pm-location"
          label="Punto de venta"
          placeholder="Selecciona un punto de venta"
          value={selectedId}
          options={locations.map((item) => ({
            value: item.id,
            label:
              item.name + (item.address ? " · " + item.address : ""),
          }))}
          onValueChange={onSelect}
          contentClassName="pm-select-content"
          contentStyle={theme}
        />
      </div>
    </BottomSheet>
  );
}
