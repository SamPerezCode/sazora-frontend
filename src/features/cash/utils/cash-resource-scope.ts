import type { AuthSession } from "../../auth/types/auth.types";
export function cashResourceScope(session: AuthSession, resource = "board") {
  const access = session.authorization.locationAccess;
  return JSON.stringify([
    session.business.id,
    session.membership.id,
    [...session.authorization.permissions].sort(),
    access.hasGlobalAccess,
    access.defaultLocationId,
    [...access.locations.map((l) => l.id)].sort(),
    resource,
  ]);
}
