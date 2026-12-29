import type { AuthSession } from "../../auth/types/auth.types";
const event = "sazora:kitchen-print-choice";
function key(session: AuthSession, locationId: string, orderId: string) {
  return (
    "sazora.kitchen-print-choice.v1:" +
    JSON.stringify([
      session.user.id,
      session.business.id,
      session.membership.id,
      locationId,
      orderId,
    ])
  );
}
export function readKitchenPrintChoice(
  session: AuthSession,
  locationId: string,
  orderId: string,
) {
  try {
    return localStorage.getItem(key(session, locationId, orderId)) !== "false";
  } catch {
    return true;
  }
}
export function setKitchenPrintChoice(
  session: AuthSession,
  locationId: string,
  orderId: string,
  checked: boolean,
) {
  localStorage.setItem(key(session, locationId, orderId), String(checked));
  window.dispatchEvent(new Event(event));
}
export function resetKitchenPrintChoice(
  session: AuthSession,
  locationId: string,
  orderId: string,
) {
  // Only the next action resets to checked. Submitted printing journals stay immutable.
  try {
    localStorage.removeItem(key(session, locationId, orderId));
    window.dispatchEvent(new Event(event));
  } catch {
    /* Keep the last visible choice. */
  }
}
export function subscribeKitchenPrintChoice(listener: () => void) {
  window.addEventListener(event, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(event, listener);
    window.removeEventListener("storage", listener);
  };
}
