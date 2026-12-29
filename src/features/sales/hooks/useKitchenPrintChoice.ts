import { useState, useSyncExternalStore } from "react";
import type { AuthSession } from "../../auth/types/auth.types";
import {
  readKitchenPrintChoice,
  setKitchenPrintChoice,
  subscribeKitchenPrintChoice,
} from "../../printing/services/kitchen-print-choice.service";
export function useKitchenPrintChoice(
  session: AuthSession,
  locationId: string,
  orderId: string | null | undefined,
) {
  const [draft, setDraft] = useState(true);
  const checked = useSyncExternalStore(
    subscribeKitchenPrintChoice,
    () =>
      orderId ? readKitchenPrintChoice(session, locationId, orderId) : true,
    () => true,
  );
  return {
    checked: orderId ? checked : draft,
    onChange: (value: boolean) => {
      if (orderId) setKitchenPrintChoice(session, locationId, orderId, value);
      else setDraft(value);
    },
  };
}
