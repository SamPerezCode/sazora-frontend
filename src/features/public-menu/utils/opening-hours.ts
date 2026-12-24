export type OpeningStatus = "open" | "closed" | "unknown";

/** Only an unambiguous daily range is supported; never guess days from prose. */
export function parseOpeningHours(
  text: string | null
): [number, number] | null {
  const normalized = (text ?? "")
    .toLowerCase()
    .replace(/[\s.]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/^de/, "")
    .replace(/hasta/g, "-");
  if (normalized === "24horas" || normalized === "24/7")
    return [0, 1440];
  const match = normalized.match(
    /^(\d{1,2})(?::(\d{2}))?(am|pm)?-(\d{1,2})(?::(\d{2}))?(am|pm)?$/
  );
  if (!match || Boolean(match[3]) !== Boolean(match[6])) return null;
  function minutes(
    hour: string,
    minute: string | undefined,
    period: string | undefined,
    end: boolean
  ) {
    const h = Number(hour),
      m = Number(minute ?? "0");
    if (m > 59) return null;
    if (period)
      return h >= 1 && h <= 12
        ? ((h % 12) + (period === "pm" ? 12 : 0)) * 60 + m
        : null;
    if (end && h === 24 && m === 0) return 1440;
    return h <= 23 ? h * 60 + m : null;
  }
  const start = minutes(match[1], match[2], match[3], false);
  const end = minutes(match[4], match[5], match[6], true);
  return start === null || end === null || start === end
    ? null
    : [start, end];
}

export function openingStatus(
  text: string | null,
  timezone: string,
  now = new Date()
): OpeningStatus {
  const range = parseOpeningHours(text);
  if (!range) return "unknown";
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const minute =
      Number(parts.find((part) => part.type === "hour")?.value) * 60 +
      Number(parts.find((part) => part.type === "minute")?.value);
    if (!Number.isFinite(minute)) return "unknown";
    const [start, end] = range;
    const open =
      start < end
        ? minute >= start && minute < end
        : minute >= start || minute < end;
    return open ? "open" : "closed";
  } catch {
    return "unknown";
  }
}
