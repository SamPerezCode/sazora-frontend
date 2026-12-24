import { Navigate, useLocation } from "react-router";

/** Keep shared category anchors and query parameters on renamed entry points. */
export function LegacyRedirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={to + search + hash} replace />;
}
