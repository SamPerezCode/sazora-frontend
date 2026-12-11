import type { AuthSession } from "../../auth/types/auth.types";
import { getOrder, type SalesScope } from "../../sales/services/sales.service";
import { isPublicPrintOrder } from "./print-order-policy";
import { advanceMessage, getAdvancePayment, retryAdvancePreparation } from "../../sales/services/advance-payment.service";
import {
  confirmWithInitialKitchenPrint,
  resumeInitialKitchenPrint,
} from "./kitchen-initial-print.service";

// Aceptar una solicitud no confirma ni cobra el pedido. Esta operación se
// utiliza únicamente al pulsar Confirmar y enviar a cocina, con pago verificado.
export async function confirmPublicOrderWithPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
) {
  const current = await getOrder(session.accessToken, orderId, scope);
  if (!isPublicPrintOrder(current)) {
    throw new Error("El pedido no corresponde al menú público.");
  }
  const context = { session, scope, orderId };
  const advance = await getAdvancePayment(context);
  if (advance) {
    const result = await retryAdvancePreparation(context);
    if (result.confirmation.status === "PENDING") throw new Error(advanceMessage(result));
    return null;
  }
  if (["CONFIRMED", "DELIVERED", "CLOSED"].includes(current.status)) {
    await resumeInitialKitchenPrint(session, scope, orderId);
    return null;
  }
  if (current.status !== "OPEN" || current.paymentStatus !== "VERIFIED") {
    throw new Error("El pedido debe estar abierto y con pago verificado.");
  }
  try {
    return await confirmWithInitialKitchenPrint(session, scope, orderId);
  } catch (cause) {
    // La respuesta pudo perderse después de confirmar. Consultar antes de
    // ofrecer otro intento; la recuperación solo procesa la intención guardada.
    const recovered = await getOrder(session.accessToken, orderId, scope);
    if (["CONFIRMED", "DELIVERED", "CLOSED"].includes(recovered.status)) {
      await resumeInitialKitchenPrint(session, scope, orderId);
      return null;
    }
    throw cause;
  }
}
