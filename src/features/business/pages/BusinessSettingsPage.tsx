import { useId, useRef, useState } from "react";
import {
  Building2,
  ChefHat,
  ImagePlus,
  Palette,
  Printer,
  RotateCcw,
  Save,
  Users,
  UtensilsCrossed,
  Copy,
  ExternalLink,
} from "lucide-react";
import { useAppShell } from "../../../app/layout/shell-context";
import { Alert } from "../../../components/feedback/Alert";
import { LoadingState } from "../../../components/feedback/LoadingState";
import { Toggle } from "../../../components/forms/Toggle";
import { TextAreaField } from "../../../components/forms/TextAreaField";
import { TextField } from "../../../components/forms/TextField";
import { Avatar } from "../../../components/ui/Avatar";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { DiningTableIcon } from "../../../components/ui/DiningTableIcon";
import { resolveFileUrl } from "../../../lib/files";
import { PreparationAreasPanel } from "../../preparation-areas/components/PreparationAreasPanel";
import { RestaurantTablesPanel } from "../../restaurant-tables/components/RestaurantTablesPanel";
import { EmployeesPanel } from "../../employees/components/EmployeesPanel";
import { useTimedMessage } from "../../../hooks/useTimedMessage";
import { publicPagePaths } from "../../public-menu/utils/public-site";
import {
  DiscardChangesDialog,
  UnsavedChangesGuard,
} from "../../../components/feedback/UnsavedChangesGuard";

import type {
  BusinessSettings,
  BusinessSettingsResource,
  SettingsSection,
} from "../schemas/business-settings.schema";
import {
  BrandPreview,
  TicketPreview,
} from "../components/BusinessPreviews";
import { useSettingsEditor } from "../hooks/useSettingsEditor";

const tabs = [
  {
    id: "information",
    label: "Perfil público",
    icon: Building2,
    description:
      "Información comercial general que ven los clientes.",
  },
  {
    id: "brand",
    label: "Marca y colores",
    icon: Palette,
    description:
      "Logo y colores de tu restaurante para el perfil y el menú público.",
  },
  {
    id: "ticket",
    label: "Comanda de cocina",
    icon: Printer,
    description: "Cómo se imprime el pedido para tu cocina.",
  },
  {
    id: "menu",
    label: "Menú público",
    icon: UtensilsCrossed,
    description: "Presentación y disponibilidad de tu menú público.",
  },
  {
    id: "tables",
    label: "Mesas",
    icon: DiningTableIcon,
    description: "Administra los espacios de atención de tu negocio.",
  },
  {
    id: "areas",
    label: "Áreas de preparación",
    icon: ChefHat,
    description:
      "Organiza dónde se prepara o despacha cada producto.",
  },
  {
    id: "employees",
    label: "Empleados y roles",
    icon: Users,
    description: "Administra tu equipo y sus funciones.",
  },
] as const;

const informationFields = [
  {
    key: "name",
    label: "Nombre comercial visible",
    placeholder: "Ej. Mokai Panadería Café",
    max: 120,
  },
  {
    key: "tagline",
    label: "Eslogan o frase corta",
    placeholder: "Ej. Pan artesanal y café de origen",
    max: 160,
  },
  {
    key: "phone",
    label: "Teléfono público general",
    placeholder: "Ej. 601 745 2210",
    max: 30,
  },
  {
    key: "address",
    label: "Dirección pública general",
    placeholder: "Ej. Carrera 11 #82-14, Bogotá",
    max: 250,
  },
  {
    key: "openingHoursText",
    label: "Horario público general",
    placeholder: "Ej. Lunes a sábado, 7:00 a. m. a 8:00 p. m.",
    max: 200,
  },
  {
    key: "instagram",
    label: "Instagram",
    placeholder: "Ej. @instagram",
    max: 100,
  },
] as const;

const colors = [
  {
    key: "primaryColor",
    label: "Color principal",
  },
  {
    key: "accentColor",
    label: "Color de acento",
  },
] as const;

export function BusinessSettingsPage({
  section = "information",
}: {
  section?: SettingsSection;
}) {
  const { settings, session } = useAppShell();

  if (settings.loading && !settings.data) {
    return (
      <Card>
        <LoadingState message="Cargando configuración…" />
      </Card>
    );
  }

  return (
    <>
      {(settings.error || !settings.data) && (
        <Alert>
          <p>
            {settings.error ??
              "No pudimos consultar la configuración."}
          </p>

          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={settings.retry}
            disabled={settings.busy}
          >
            Reintentar
          </Button>
        </Alert>
      )}

      {settings.data && (
        <BusinessSettingsEditor
          key={`${settings.data.businessId}:${session.membership.id}`}
          settings={settings.data}
          resource={settings}
          section={section}
        />
      )}
    </>
  );
}

function BusinessSettingsEditor({
  settings,
  resource,
  section,
}: {
  settings: BusinessSettings;
  resource: BusinessSettingsResource;
  section: SettingsSection;
}) {
  const editor = useSettingsEditor(settings, resource, section);

  const [discard, setDiscard] = useState(false);
  const { draft, notice } = editor;
  const [managementTab, setManagementTab] = useState<
    "areas" | "tables" | "employees" | null
  >(null);

  const areasOpen = managementTab === "areas";
  const tablesOpen = managementTab === "tables";
  const employeesOpen = managementTab === "employees";
  const active = managementTab ?? editor.active;

  const id = useId();
  const upload = useRef<HTMLInputElement>(null);

  const selectedTab = tabs.find((tab) => tab.id === active)!;
  const Icon = selectedTab.icon;

  const [menuLinkMessage, setMenuLinkMessage] = useTimedMessage();

  const publicMenuUrl = settings.slug
    ? new URL(
        `/menu/${encodeURIComponent(settings.slug)}`,
        "https://lemokaicoffe.com.co"
      ).href
    : "";

  async function copyPublicMenuLink(): Promise<void> {
    if (!publicMenuUrl) return;

    try {
      await navigator.clipboard.writeText(publicMenuUrl);
      setMenuLinkMessage("Enlace copiado.");
    } catch {
      setMenuLinkMessage(
        "No se pudo copiar automáticamente. Selecciona el enlace y cópialo manualmente."
      );
    }
  }

  function activateTab(
    next: SettingsSection | "areas" | "tables" | "employees"
  ): void {
    if (
      next === "areas" ||
      next === "tables" ||
      next === "employees"
    ) {
      setManagementTab(next);
    } else {
      setManagementTab(null);
      editor.setActive(next);
    }

    document.getElementById(`${id}-tab-${next}`)?.focus();
  }

  return (
    <div
      className="business-settings"
      data-management={managementTab !== null}
    >
      <UnsavedChangesGuard
        dirty={editor.dirty(editor.active) || !!editor.selection}
        busy={resource.busy}
      />

      {discard && (
        <DiscardChangesDialog
          onCancel={() => setDiscard(false)}
          onDiscard={() => {
            editor.resetSection();
            setDiscard(false);
          }}
        />
      )}
      <div className="business-settings-editor">
        <div
          role="tablist"
          aria-label="Configuración del negocio"
          className="business-settings-tabs"
        >
          {tabs.map((tab, index) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${id}-tab-${tab.id}`}
              aria-label={tab.label}
              title={tab.label}
              aria-selected={active === tab.id}
              aria-controls={`${id}-panel-${tab.id}`}
              tabIndex={active === tab.id ? 0 : -1}
              onClick={() => activateTab(tab.id)}
              onKeyDown={(event) => {
                let next: number;

                if (event.key === "ArrowRight") {
                  next = (index + 1) % tabs.length;
                } else if (event.key === "ArrowLeft") {
                  next = (index + tabs.length - 1) % tabs.length;
                } else if (event.key === "Home") {
                  next = 0;
                } else if (event.key === "End") {
                  next = tabs.length - 1;
                } else {
                  return;
                }

                event.preventDefault();
                activateTab(tabs[next].id);
              }}
            >
              <tab.icon
                aria-hidden="true"
                size={18}
                strokeWidth={1.75}
              />

              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={`${id}-panel-areas`}
          aria-labelledby={`${id}-tab-areas`}
          hidden={!areasOpen}
          tabIndex={0}
        >
          {areasOpen && <PreparationAreasPanel />}
        </div>

        <div
          role="tabpanel"
          id={`${id}-panel-tables`}
          aria-labelledby={`${id}-tab-tables`}
          hidden={!tablesOpen}
          tabIndex={0}
        >
          {tablesOpen && <RestaurantTablesPanel />}
        </div>

        <div
          role="tabpanel"
          id={`${id}-panel-employees`}
          aria-labelledby={`${id}-tab-employees`}
          hidden={!employeesOpen}
          tabIndex={0}
        >
          {employeesOpen && <EmployeesPanel />}
        </div>

        {tabs
          .filter(
            (tab) =>
              tab.id !== "areas" &&
              tab.id !== "tables" &&
              tab.id !== "employees"
          )
          .map((tab) => (
            <div
              key={tab.id}
              role="tabpanel"
              id={`${id}-panel-${tab.id}`}
              aria-labelledby={`${id}-tab-${tab.id}`}
              hidden={active !== tab.id}
              tabIndex={0}
            >
              {active === tab.id && (
                <Card>
                  <h2 className="flex items-center gap-2 text-base font-bold text-heading">
                    <Icon
                      aria-hidden="true"
                      size={18}
                      className="shrink-0 text-accent"
                    />
                    {selectedTab.label}
                  </h2>

                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    {selectedTab.description}
                  </p>

                  {active === "information" && (
                    <p className="mt-3 text-xs text-muted">
                      La dirección y el horario corresponden a la
                      información pública general. Posteriormente
                      podrán configurarse por sede.
                    </p>
                  )}

                  <form
                    noValidate
                    className="mt-5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void editor.save(
                        editor.active,
                        event.currentTarget
                      );
                    }}
                  >
                    <fieldset
                      disabled={resource.busy}
                      className="min-w-0 space-y-5"
                    >
                      <legend className="sr-only">
                        {selectedTab.label}
                      </legend>

                      {active === "information" && (
                        <div className="business-settings-fields">
                          {informationFields.map((field) => (
                            <TextField
                              key={field.key}
                              name={field.key}
                              label={field.label}
                              placeholder={field.placeholder}
                              value={draft[field.key]}
                              onChange={(event) =>
                                editor.change(
                                  field.key,
                                  event.target.value
                                )
                              }
                              error={notice.errors[field.key]}
                              maxLength={field.max}
                              required={field.key === "name"}
                              type={
                                field.key === "phone" ? "tel" : "text"
                              }
                              className={
                                !notice.errors[field.key]
                                  ? "border-outline dark:border-outline"
                                  : ""
                              }
                            />
                          ))}
                        </div>
                      )}

                      {active === "brand" && (
                        <>
                          <div className="business-logo-controls">
                            <Avatar
                              name={draft.name}
                              src={
                                editor.selection?.url ??
                                resolveFileUrl(settings.logoUrl)
                              }
                              size="xl"
                            />

                            <div className="business-logo-actions space-y-2">
                              <div className="business-logo-buttons">
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    upload.current?.click()
                                  }
                                >
                                  <ImagePlus
                                    aria-hidden="true"
                                    size={16}
                                  />
                                  Subir logo
                                </Button>

                                {settings.logoUrl &&
                                  !editor.selection && (
                                    <Button
                                      size="sm"
                                      variant="danger"
                                      onClick={() =>
                                        void editor.saveLogo(true)
                                      }
                                    >
                                      Eliminar logo
                                    </Button>
                                  )}
                              </div>

                              <input
                                ref={upload}
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="hidden"
                                aria-label="Seleccionar logo"
                                onChange={(event) => {
                                  editor.selectLogo(
                                    event.target.files?.[0]
                                  );
                                  event.target.value = "";
                                }}
                              />

                              <p className="business-logo-help text-xs text-muted">
                                JPEG, PNG o WebP. Máximo 5 MB.
                              </p>
                            </div>
                          </div>

                          {editor.selection && (
                            <div className="space-y-2">
                              <p className="break-all text-xs text-muted">
                                {editor.selection.file.name}
                                {" · Vista previa sin guardar"}
                              </p>

                              <div className="flex flex-wrap gap-2">
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    void editor.saveLogo()
                                  }
                                >
                                  Guardar logo
                                </Button>

                                <Button
                                  size="sm"
                                  variant="cancel"
                                  onClick={editor.clearSelection}
                                >
                                  Cancelar selección
                                </Button>
                              </div>
                            </div>
                          )}

                          {editor.logoNotice && (
                            <p
                              role={
                                editor.logoError ? "alert" : "status"
                              }
                              className={`text-xs ${
                                editor.logoError
                                  ? "text-[var(--shell-danger)]"
                                  : "text-muted"
                              }`}
                            >
                              {editor.logoNotice}
                            </p>
                          )}

                          <div className="business-settings-fields">
                            {colors.map((color) => (
                              <div
                                key={color.key}
                                className="business-color-field"
                              >
                                <input
                                  type="color"
                                  aria-label={`Seleccionar ${color.label.toLowerCase()}`}
                                  value={
                                    /^#[0-9a-f]{6}$/i.test(
                                      draft[color.key]
                                    )
                                      ? draft[color.key]
                                      : settings[color.key]
                                  }
                                  onChange={(event) =>
                                    editor.change(
                                      color.key,
                                      event.target.value
                                    )
                                  }
                                />

                                <TextField
                                  label={color.label}
                                  name={color.key}
                                  placeholder={
                                    color.key === "primaryColor"
                                      ? "#1C2A4D"
                                      : "#F97316"
                                  }
                                  value={draft[color.key]}
                                  maxLength={7}
                                  onChange={(event) =>
                                    editor.change(
                                      color.key,
                                      event.target.value
                                    )
                                  }
                                  error={notice.errors[color.key]}
                                  spellCheck={false}
                                  className={
                                    !notice.errors[color.key]
                                      ? "border-outline dark:border-outline"
                                      : ""
                                  }
                                />
                              </div>
                            ))}
                          </div>

                          <div className="space-y-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={editor.resetColors}
                              disabled={
                                !editor.dirty("brand") ||
                                resource.busy
                              }
                            >
                              <RotateCcw
                                aria-hidden="true"
                                size={16}
                              />
                              Deshacer cambios de color
                            </Button>

                            <p className="text-xs leading-relaxed text-muted">
                              Vuelve a los últimos colores guardados.
                            </p>
                          </div>
                        </>
                      )}

                      {active === "ticket" && (
                        <>
                          <TextAreaField
                            name="kitchenTicketFooter"
                            label="Nota final de la comanda"
                            placeholder="Ej. Verificar las notas del pedido antes de despachar."
                            value={draft.kitchenTicketFooter}
                            maxLength={500}
                            error={notice.errors.kitchenTicketFooter}
                            onChange={(event) =>
                              editor.change(
                                "kitchenTicketFooter",
                                event.target.value
                              )
                            }
                          />

                          <p className="text-xs leading-relaxed text-muted">
                            El nombre de tu restaurante siempre
                            encabeza la comanda; Sazora aparece al pie
                            como firma de la aplicación.
                          </p>
                        </>
                      )}

                      {active === "menu" && (
                        <>
                          <div className="space-y-3">
                            <div className="space-y-2">
                              <p
                                id={`${id}-public-menu-link-label`}
                                className="text-[0.6875rem] font-semibold uppercase tracking-widest text-muted"
                              >
                                Enlace de tu menú público
                              </p>

                              {publicMenuUrl ? (
                                <a
                                  id={`${id}-public-menu-link`}
                                  href={publicMenuUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-describedby={`${id}-public-menu-link-help`}
                                  className="flex min-h-11 items-center gap-3 rounded-2xl border border-input-border bg-surface/50 px-4 py-3 text-sm text-heading transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 dark:bg-secondary/60"
                                >
                                  <span className="min-w-0 flex-1 break-all underline underline-offset-4">
                                    {publicMenuUrl}
                                  </span>

                                  <ExternalLink
                                    aria-hidden="true"
                                    size={16}
                                    strokeWidth={1.75}
                                    className="shrink-0"
                                  />

                                  <span className="sr-only">
                                    Abre en una pestaña nueva
                                  </span>
                                </a>
                              ) : (
                                <p className="text-sm text-muted">
                                  El negocio todavía no tiene un
                                  enlace.
                                </p>
                              )}
                            </div>

                            <p
                              id={`${id}-public-menu-link-help`}
                              className="text-xs leading-relaxed text-muted"
                            >
                              {settings.publicMenuEnabled
                                ? "Comparte este enlace con tus clientes. El menú muestra la configuración guardada."
                                : "Activa «Habilitar menú público» y guarda los cambios para que tus clientes puedan acceder."}
                            </p>

                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={
                                  !publicMenuUrl || resource.busy
                                }
                                onClick={() => {
                                  void copyPublicMenuLink();
                                }}
                              >
                                <Copy
                                  aria-hidden="true"
                                  size={16}
                                  strokeWidth={1.75}
                                />
                                Copiar enlace
                              </Button>

                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={
                                  !publicMenuUrl ||
                                  !settings.publicMenuEnabled ||
                                  resource.busy
                                }
                                onClick={() => {
                                  window.open(
                                    publicMenuUrl,
                                    "_blank",
                                    "noopener,noreferrer"
                                  );
                                }}
                              >
                                <ExternalLink
                                  aria-hidden="true"
                                  size={16}
                                  strokeWidth={1.75}
                                />
                                Abrir menú
                              </Button>
                            </div>

                            {settings.slug &&
                              settings.publicMenuEnabled && (
                                <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                                  <a
                                    className="text-accent underline underline-offset-4"
                                    href={
                                      publicPagePaths(settings.slug)
                                        .home
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    Página de bienvenida
                                  </a>
                                  <a
                                    className="text-accent underline underline-offset-4"
                                    href={
                                      publicPagePaths(settings.slug)
                                        .catalog
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    Carta de consulta
                                  </a>
                                </div>
                              )}

                            <p
                              role="status"
                              aria-live="polite"
                              aria-atomic="true"
                              className="text-xs leading-relaxed text-muted"
                            >
                              {menuLinkMessage}
                            </p>
                          </div>

                          <TextAreaField
                            name="publicMenuDescription"
                            label="Descripción del menú público"
                            placeholder="Ej. Disfruta nuestro pan artesanal, café y productos frescos."
                            value={draft.publicMenuDescription}
                            maxLength={500}
                            error={
                              notice.errors.publicMenuDescription
                            }
                            onChange={(event) =>
                              editor.change(
                                "publicMenuDescription",
                                event.target.value
                              )
                            }
                          />

                          <div className="space-y-3">
                            <Toggle
                              name="publicMenuEnabled"
                              label="Habilitar menú público"
                              checked={draft.publicMenuEnabled}
                              disabled={resource.busy}
                              error={notice.errors.publicMenuEnabled}
                              onChange={(event) =>
                                editor.change(
                                  "publicMenuEnabled",
                                  event.target.checked
                                )
                              }
                            />

                            <Toggle
                              name="publicOrderingEnabled"
                              label="Permitir pedidos desde el menú público"
                              description="Para recibir pedidos, el menú público debe estar habilitado."
                              checked={draft.publicOrderingEnabled}
                              disabled={
                                !draft.publicMenuEnabled ||
                                resource.busy
                              }
                              error={
                                notice.errors.publicOrderingEnabled
                              }
                              onChange={(event) =>
                                editor.change(
                                  "publicOrderingEnabled",
                                  event.target.checked
                                )
                              }
                            />
                          </div>
                        </>
                      )}
                    </fieldset>

                    {notice.message && !notice.success && (
                      <Alert className="mt-5">{notice.message}</Alert>
                    )}

                    <div className="business-settings-save">
                      <p role="status" className="text-xs text-muted">
                        {resource.busy
                          ? "Guardando…"
                          : active === "brand" && editor.selection
                            ? "Logo pendiente de guardar."
                            : notice.success
                              ? notice.message
                              : editor.dirty(editor.active)
                                ? "Tienes cambios sin guardar."
                                : "Todo está guardado."}
                      </p>

                      <div className="configuration-save-actions">
                        <Button
                          variant="cancel"
                          size="sm"
                          disabled={
                            resource.busy ||
                            (!editor.dirty(editor.active) &&
                              !editor.selection)
                          }
                          onClick={() => setDiscard(true)}
                        >
                          <span>Cancelar cambios</span>
                        </Button>

                        <Button
                          type="submit"
                          size="sm"
                          disabled={
                            !editor.dirty(editor.active) ||
                            resource.busy
                          }
                          loading={resource.busy}
                          loadingText="Guardando…"
                        >
                          <Save aria-hidden="true" size={16} />
                          <span>Guardar cambios</span>
                        </Button>
                      </div>
                    </div>
                  </form>
                </Card>
              )}
            </div>
          ))}
      </div>
      {managementTab === null && (
        <aside className="business-settings-preview">
          {active === "ticket" ? (
            <TicketPreview draft={draft} />
          ) : (
            <BrandPreview
              draft={draft}
              settings={settings}
              localLogo={editor.selection?.url ?? null}
            />
          )}
        </aside>
      )}
    </div>
  );
}
