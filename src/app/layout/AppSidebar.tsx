import { NavLink, useLocation } from "react-router";
import {
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import symbol from "../../assets/brand/sazora_icon_dark.png";
import { Avatar } from "../../components/ui/Avatar";
import { IconButton } from "../../components/ui/IconButton";
import { SidebarGroup } from "./SidebarGroup";
import type { BusinessIdentity } from "../../features/business/schemas/business-profile.schema";
import type { AuthSession } from "../../features/auth/types/auth.types";
import { getNavigation, ROLE_LABELS } from "../navigation";
import { CollapsedSidebarItem } from "./CollapsedSidebarItem";
import { useNewPublicRequestCount } from "../../features/sales/hooks/useNewPublicRequestCount";

interface AppSidebarProps {
  session: AuthSession;
  business: BusinessIdentity;
  collapsed: boolean;
  mobile?: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
  onLogout?: () => void;
}

export function AppSidebar({
  session,
  business,
  collapsed,
  mobile = false,
  onToggle,
  onNavigate,
  onLogout,
}: AppSidebarProps) {
  const { pathname } = useLocation();
  const newRequests = useNewPublicRequestCount(session);
  const items = getNavigation(session.authorization);
  const settings = items.find((item) => item.group === "business");

  const ToggleIcon = mobile
    ? X
    : collapsed
      ? PanelLeftOpen
      : PanelLeftClose;

  return (
    <aside className="shell-sidebar" data-collapsed={collapsed}>
      <div className="shell-brand-row">
        <NavLink
          to="/"
          className="shell-brand"
          onClick={onNavigate}
          aria-label="Sazora, ir al inicio"
        >
          <img
            src={symbol}
            alt=""
            className="size-12 object-contain"
          />

          <span className="shell-label font-semibold tracking-wider">
            SAZORA
          </span>
        </NavLink>

        <IconButton
          label={
            mobile
              ? "Cerrar menú"
              : collapsed
                ? "Expandir menú"
                : "Plegar menú"
          }
          onClick={onToggle}
          aria-expanded={mobile || !collapsed}
          variant="sidebar"
        >
          <ToggleIcon
            aria-hidden="true"
            size={18}
            strokeWidth={1.75}
          />
        </IconButton>
      </div>

      <nav
        aria-label="Navegación principal"
        className="shell-navigation"
      >
        {items
          .filter((item) => mobile || item.group === "main")
          .map((item) => {
            const badgeCount =
              item.id === "public-orders" ? newRequests : 0;

            const accessibleLabel =
              badgeCount > 0
                ? item.label +
                  ", " +
                  badgeCount +
                  " solicitudes nuevas"
                : item.label;
            if (collapsed && !mobile) {
              return (
                <CollapsedSidebarItem
                  key={`${item.id}:${pathname}`}
                  item={item}
                  badgeCount={badgeCount}
                  onNavigate={onNavigate}
                />
              );
            }

            if (item.status === "group") {
              return (
                <SidebarGroup
                  key={`${item.id}:${pathname}`}
                  item={item}
                  collapsed={collapsed}
                  onExpand={onToggle}
                  onNavigate={onNavigate}
                />
              );
            }
            const Icon = item.icon;

            const content = (
              <>
                <Icon
                  aria-hidden="true"
                  size={18}
                  strokeWidth={1.75}
                />
                <span className="shell-label shell-nav-label">
                  {item.label}
                </span>
                {badgeCount > 0 && (
                  <span
                    className="shell-request-count"
                    aria-hidden="true"
                  >
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}{" "}
              </>
            );

            return item.status === "ready" ? (
              <NavLink
                key={item.id}
                to={item.to}
                end
                onClick={onNavigate}
                title={accessibleLabel}
                aria-label={accessibleLabel}
                className={({ isActive }) =>
                  `shell-nav-item ${isActive ? "is-active" : ""}`
                }
              >
                {content}
              </NavLink>
            ) : (
              <button
                key={item.id}
                type="button"
                disabled
                title={`${item.label} · Próximamente`}
                aria-label={`${item.label}, próximamente`}
                className="shell-nav-item"
              >
                {content}
              </button>
            );
          })}
      </nav>

      <div className="shell-business" title={business.name}>
        {collapsed && !mobile && settings?.status === "ready" ? (
          <NavLink
            to={settings.to}
            onClick={onNavigate}
            className="shell-business-link"
            aria-label={`Configuración de ${business.name}`}
            title="Configuración "
          >
            <Avatar name={business.name} src={business.logoUrl} />

            <div className="shell-label min-w-0">
              <p className="text-[0.625rem] text-slate-300">
                Organización
              </p>

              <p className="truncate text-sm font-semibold">
                {business.name}
              </p>
            </div>
          </NavLink>
        ) : (
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={business.name} src={business.logoUrl} />

            <div className="shell-label min-w-0">
              <p className="text-[0.625rem] text-slate-300">
                Organización
              </p>

              <p className="truncate text-sm font-semibold">
                {business.name}
              </p>
            </div>
          </div>
        )}

        {!mobile && settings?.status === "ready" && (
          <NavLink
            to={settings.to}
            onClick={onNavigate}
            className="shell-settings shell-label"
          >
            <settings.icon
              aria-hidden="true"
              size={16}
              strokeWidth={1.75}
            />
            Configuración
          </NavLink>
        )}

        {!mobile && (
          <div className="shell-label mt-3 border-t border-white/15 pt-3">
            <p
              className="truncate text-xs"
              title={session.user.fullName}
            >
              {session.user.fullName}
            </p>

            <p className="mt-1 text-[0.625rem] text-slate-300">
              {session.authorization.roles
                .map((role) => ROLE_LABELS[role] ?? role)
                .join(" · ")}
            </p>
          </div>
        )}

        {mobile && onLogout && (
          <button
            type="button"
            className="shell-drawer-logout"
            onClick={onLogout}
          >
            <LogOut size={18} aria-hidden="true" />
            Cerrar sesión
          </button>
        )}
      </div>
    </aside>
  );
}
