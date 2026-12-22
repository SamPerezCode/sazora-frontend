import { quantity } from "../../../utils/inventory-value";

import type {
  QuickProduction,
  QuickProductionLine,
  QuickProductionSummary,
} from "../schemas/quick-production.schemas";

export function matchesQuickProduction(
  row: QuickProductionSummary,
  detail:
    | { lines: Pick<QuickProductionLine, "inventoryItemName">[] }
    | undefined,
  search: string
) {
  const normalize = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("es-CO");
  const terms = normalize(search).trim().split(/\s+/).filter(Boolean);
  const text = normalize(
    [
      "P-" + row.id,
      "M-" + row.id,
      row.location?.name,
      row.createdByName,
      row.externalReference,
      row.notes,
      ...(detail?.lines.map((line) => line.inventoryItemName) ?? []),
    ]
      .filter(Boolean)
      .join(" ")
  );
  return terms.every((term) => text.includes(term));
}

export function quickDate(value: string, zone: string) {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export function quickLineText(line: QuickProductionLine) {
  return (
    line.inventoryItemName +
    " · " +
    quantity(line.quantity, line.baseUnit)
  );
}

export function quickCost(
  production: QuickProduction
): string | null {
  return production.costSummary?.totalCost ?? null;
}
