import { describe, expect, it } from "vitest";
import type { CurrentSession } from "../src/features/auth/types/auth.types";
import { canAccessDashboard } from "../src/features/auth/utils/permissions";
import {
  authorizedModulePath,
  resolveSessionAccess,
} from "../src/features/auth/utils/resolve-session-access";

function session(permissions: string[]): CurrentSession {
  return {
    tokenType: "access",
    userId: "1",
    businessId: "1",
    membershipId: "1",
    authVersion: 1,
    roles: ["WAITER"],
    permissions,
    locationAccess: {
      hasGlobalAccess: false,
      defaultLocationId: null,
      locations: [],
    },
  };
}

describe("acceso al resumen general", () => {
  it("excluye el panel y un destino recordado sin permiso de configuración", () => {
    const current = session(["dashboard.read", "orders.read"]);
    expect(canAccessDashboard(current)).toBe(false);
    expect(authorizedModulePath(current, "/panel")).toBeNull();
    const access = resolveSessionAccess(current, "/panel");
    expect(access.allowedPaths).not.toContain("/panel");
    expect(access.home).toBe("/ventas");
  });

  it("conserva el panel para quien puede consultar resumen y configuración", () => {
    const current = session(["dashboard.read", "business.settings.read"]);
    expect(canAccessDashboard(current)).toBe(true);
    expect(resolveSessionAccess(current).allowedPaths).toContain("/panel");
  });

  it("no concede acceso al resumen solo por poder consultar configuración", () => {
    expect(canAccessDashboard(session(["business.settings.read"]))).toBe(false);
  });
});
