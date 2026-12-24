// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  openingStatus,
  parseOpeningHours,
} from "../src/features/public-menu/utils/opening-hours";
import { ClosedBadge } from "../src/features/public-menu/components/ClosedBadge";

afterEach(() => {
  vi.useRealTimers();
});
const zone = "America/Bogota";
describe("public opening hours", () => {
  it.each([
    "7:00 a. m. - 10:00 p. m.",
    "07:00 - 22:00",
    "7am–10pm",
    "De 7:00 a.m. hasta 10:00 p.m.",
  ])("reads the daily range %s", (text) => {
    expect(parseOpeningHours(text)).toEqual([420, 1320]);
  });
  it("uses the business timezone and exact opening/closing boundaries", () => {
    expect(
      openingStatus(
        "07:00 - 22:00",
        zone,
        new Date("2026-12-23T11:59:00Z")
      )
    ).toBe("closed");
    expect(
      openingStatus(
        "07:00 - 22:00",
        zone,
        new Date("2026-12-23T12:00:00Z")
      )
    ).toBe("open");
    expect(
      openingStatus(
        "07:00 - 22:00",
        zone,
        new Date("2026-12-24T02:59:00Z")
      )
    ).toBe("open");
    expect(
      openingStatus(
        "07:00 - 22:00",
        zone,
        new Date("2026-12-24T03:00:00Z")
      )
    ).toBe("closed");
  });
  it("supports a closing time after midnight and noon/midnight notation", () => {
    expect(parseOpeningHours("12 am - 12 pm")).toEqual([0, 720]);
    expect(
      openingStatus(
        "7pm - 2am",
        zone,
        new Date("2026-12-24T06:00:00Z")
      )
    ).toBe("open");
    expect(
      openingStatus(
        "7pm - 2am",
        zone,
        new Date("2026-12-24T07:00:00Z")
      )
    ).toBe("closed");
    expect(parseOpeningHours("07:00 - 24:00")).toEqual([420, 1440]);
  });
  it.each([
    null,
    "",
    "Lunes a viernes 07:00 - 22:00",
    "25:00 - 30:00",
    "7am - 10",
    "7:70am - 10pm",
    "7am - 7am",
  ])(
    "does not guess an ambiguous or unsupported schedule %s",
    (text) => {
      expect(openingStatus(text, zone)).toBe("unknown");
    }
  );
  it("supports 24-hour service and ignores invalid timezones", () => {
    expect(openingStatus("24 horas", zone)).toBe("open");
    expect(openingStatus("07:00 - 22:00", "invalid-zone")).toBe(
      "unknown"
    );
  });
  it("updates a mounted badge when closing time arrives and when hours are extended", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T02:59:45Z"));
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <ClosedBadge
            business={{
              openingHoursText: "07:00 - 22:00",
              timezone: zone,
            }}
          />
        )
      );
      expect(host.textContent).toBe("");
      await act(async () => {
        vi.advanceTimersByTime(30000);
      });
      expect(host.textContent).toBe("Cerrado");
      await act(async () =>
        root.render(
          <ClosedBadge
            business={{
              openingHoursText: "07:00 - 23:00",
              timezone: zone,
            }}
          />
        )
      );
      expect(host.textContent).toBe("");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
