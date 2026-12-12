type AvailabilityRow = {
  productId: string;
  productName: string;
  isAvailable: boolean;
  isInventoryTracked: boolean;
  maxOrderQuantity: number | null;
};

export function preorderStockIssue(
  rows: readonly AvailabilityRow[],
  quantities: ReadonlyMap<string, number>,
) {
  for (const [id, quantity] of quantities) {
    const row = rows.find((entry) => entry.productId === id);
    if (!row) return "No se pudo verificar un producto del pedido. Actualiza la disponibilidad.";
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 65_535) {
      return `${row.productName}: revisa la cantidad del pedido.`;
    }
    if (!row.isAvailable || row.maxOrderQuantity === 0) {
      return `${row.productName}: no está disponible en este punto de venta.`;
    }
    if (row.isInventoryTracked && row.maxOrderQuantity === null) {
      return `${row.productName}: no se pudo verificar la cantidad disponible.`;
    }
    if (row.maxOrderQuantity !== null && quantity > row.maxOrderQuantity) {
      return `${row.productName}: máximo disponible ${row.maxOrderQuantity} unidades. Reduce la cantidad antes de guardar.`;
    }
  }
  return "";
}
