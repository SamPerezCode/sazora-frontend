import { useEffect, useState } from "react";
import type { PublicBusiness } from "../schemas/public-menu.schema";
import { openingStatus } from "../utils/opening-hours";
import "../closed-badge.css";

export function ClosedBadge({
  business,
}: {
  business: Pick<PublicBusiness, "openingHoursText" | "timezone">;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = window.setInterval(update, 30000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  if (
    openingStatus(
      business.openingHoursText,
      business.timezone,
      now
    ) !== "closed"
  )
    return null;
  return (
    <span
      className="pm-closed-badge"
      role="status"
      title={`Fuera del horario de atención: ${business.openingHoursText}`}
    >
      <span className="pm-closed-indicator" aria-hidden="true" />
      Cerrado
    </span>
  );
}
