// El origen público se conserva al aceptar la solicitud. No convertirlo
// en una venta presencial para habilitar la impresión.
export function isPublicPrintOrder(order: {
  sourceChannel?: string;
  serviceType: string;
}) {
  return order.sourceChannel === "PUBLIC_MENU" &&
    (order.serviceType === "TAKEAWAY" || order.serviceType === "DELIVERY");
}

export function supportsSaleAutoPrint(order: {
  sourceChannel?: string;
  serviceType: string;
}) {
  return isPublicPrintOrder(order) ||
    (order.sourceChannel === "IN_PERSON" &&
      (order.serviceType === "TABLE" || order.serviceType === "TAKEAWAY"));
}
