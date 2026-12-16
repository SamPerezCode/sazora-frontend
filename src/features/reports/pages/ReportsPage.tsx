import { WasteReport } from "../components/WasteReport";
import { useCallback, useMemo, useState } from "react";

import type { AuthSession } from "../../auth/types/auth.types";
import {
  hasPermission,
  hasGlobalLocationAccess,
} from "../../auth/utils/permissions";

import { useAppShell } from "../../../app/layout/shell-context";
import { ApiError } from "../../../lib/http/client";

import { Alert } from "../../../components/feedback/Alert";
import { Button } from "../../../components/ui/Button";
import { SelectField } from "../../../components/forms/SelectField";

import { useRemote } from "../../sales/hooks/usePublicOrders";
import {
  useSalesLocations,
  assignedSalesLocations,
  initialSalesLocation,
} from "../../sales/hooks/useSalesLocations";

import { getEmployees } from "../../employees/services/employee.service";

import { getPreparationAreas } from "../../preparation-areas/services/preparation-area.service";

import { HistoryOrderDetail } from "../../sales/components/HistoryOrderDetail";

import { useReportQuery } from "../hooks/useReportQuery";

import { SalesExportButton } from "../components/SalesExportButton";

import {
  getOverview,
  getSalesReport,
  getSalesReportFilterOptions,
  getCancellationReport,
  getKitchenReport,
  reportError,
  getPublicMenuConversion,
} from "../services/reports.service";

import { filterSchema } from "../schemas/reports.schema";

import type {
  ReportFilters as Filters,
  ReportTab,
} from "../schemas/reports.schema";

import {
  amount,
  dateRange,
  dateTime,
  eventLabels,
  initialFilters,
  number,
} from "../utils/reports.format";

import { PublicMenuConversion } from "../components/PublicMenuConversion";
import { ReportFilters } from "../components/ReportFilters";

import { Notice, ReportSkeleton } from "../components/ReportUI";
import {
  productFilterOptions,
  changeSalesFilter,
} from "../utils/product-sales";

import {
  Overview,
  SalesView,
  CancellationsView,
  KitchenView,
} from "../components/ReportViews";

import type { OrderSelection } from "../components/ReportViews";

import "../reports.css";

const tabs: { id: ReportTab; label: string }[] = [
  { id: "summary", label: "Resumen" },
  { id: "sales", label: "Ventas" },
  { id: "waste", label: "Mermas y desperdicios" },
  { id: "cancellations", label: "Cancelaciones" },
  { id: "kitchen", label: "Cocina" },
  { id: "conversion", label: "Conversión del menú" },
];

interface FilterState {
  draft: Filters;
  applied: Filters;
  page: number;
  pageSize: number;
  productPage: number;
  productPageSize: number;
  errors: Record<string, string>;
}

function newState(timezone: string): FilterState {
  const filters = initialFilters(timezone);

  return {
    draft: filters,
    applied: filters,
    page: 1,
    pageSize: 20,
    productPage: 1,
    productPageSize: 20,
    errors: {},
  };
}

export function ReportsPage() {
  const { session, settings } = useAppShell();

  if (!session.accessToken || !hasPermission(session, "sales.reports.read")) {
    return <Alert>No tienes permisos para consultar estos informes.</Alert>;
  }

  if (settings.loading) return <ReportSkeleton />;

  if (!settings.data || settings.error) {
    return (
      <ReportsContext
        key={JSON.stringify([
          session.business.id,
          session.membership.id,
          session.accessToken,
          session.authorization,
        ])}
        session={session}
      />
    );
  }

  return (
    <ReportsContent
      key={[
        session.business.id,
        session.membership.id,
        session.accessToken,
        JSON.stringify(session.authorization),
      ].join(":")}
      session={session}
      timezone={settings.data.timezone}
      currency={settings.data.currencyCode}
    />
  );
}

function ReportsContext({ session }: { session: AuthSession }) {
  const load = useCallback(
    async (signal: AbortSignal) => {
      // Esta consulta solo obtiene los metadatos del negocio.
      // El informe visible se consulta después en su zona horaria real.
      const day = new Date().toISOString().slice(0, 10);

      const data = await getPublicMenuConversion(
        session,
        hasGlobalLocationAccess(session)
          ? ""
          : initialSalesLocation(session, assignedSalesLocations(session)),
        {
          ...initialFilters("UTC"),
          from: day,
          to: day,
        },
        signal,
      );

      return data.business;
    },
    [session],
  );

  const resource = useRemote(load);

  if (resource.loading) return <ReportSkeleton />;

  if (!resource.data || resource.error) {
    return (
      <Alert>
        {resource.error || "No pudimos consultar el contexto del informe."}

        <Button variant="soft" onClick={resource.reload}>
          Reintentar
        </Button>
      </Alert>
    );
  }

  return (
    <ReportsContent
      session={session}
      timezone={resource.data.timezone}
      currency={resource.data.currencyCode}
    />
  );
}

function ReportsContent({
  session,
  timezone,
  currency,
}: {
  session: AuthSession;
  timezone: string;
  currency: string;
}) {
  const locations = useSalesLocations(session);

  const globalLocations = hasGlobalLocationAccess(session);
  const [locationId, setLocationId] = useState(() =>
    globalLocations
      ? ""
      : initialSalesLocation(session, assignedSalesLocations(session)),
  );
  const admin = session.authorization.roles.includes("ADMIN");

  const [tab, setTab] = useState<ReportTab>(admin ? "summary" : "conversion");
  const [states, setStates] = useState<Record<ReportTab, FilterState>>(() => ({
    summary: newState(timezone),
    sales: newState(timezone),
    waste: newState(timezone),
    cancellations: newState(timezone),
    kitchen: newState(timezone),
    conversion: newState(timezone),
  }));

  const [notice, setNotice] = useState("");
  const [order, setOrder] = useState<OrderSelection | null>(null);

  const active = states[tab];

  const identity = [
    session.business.id,
    session.membership.id,
    session.accessToken,
  ].join(":");

  const changeLocation = useCallback(
    (id: string) => {
      setLocationId(
        id ||
          (hasGlobalLocationAccess(session)
            ? ""
            : initialSalesLocation(session, assignedSalesLocations(session))),
      );
      setOrder(null);

      setStates((previous) => {
        const reset = (state: FilterState) => ({
          ...state,
          page: 1,
          productPage: 1,
          errors: {},
        });

        return {
          summary: reset(previous.summary),
          sales: reset(previous.sales),
          waste: reset(previous.waste),
          cancellations: reset(previous.cancellations),
          conversion: reset(previous.conversion),

          kitchen: {
            ...reset(previous.kitchen),

            draft: {
              ...previous.kitchen.draft,
              preparationAreaId: "",
            },

            applied: {
              ...previous.kitchen.applied,
              preparationAreaId: "",
            },
          },
        };
      });
    },
    [session, setLocationId, setOrder, setStates],
  );

  const handleError = useCallback(
    (error: ApiError) => {
      if (error.code === "LOCATION_NOT_FOUND") {
        setNotice(reportError(error));
        changeLocation("");
      } else if (error.code === "PREPARATION_AREA_NOT_FOUND") {
        setNotice(reportError(error));

        setStates((previous) => ({
          ...previous,

          kitchen: {
            ...previous.kitchen,
            page: 1,

            draft: {
              ...previous.kitchen.draft,
              preparationAreaId: "",
            },

            applied: {
              ...previous.kitchen.applied,
              preparationAreaId: "",
            },
          },
        }));
      } else if (error.code === "VALIDATION_ERROR") {
        setStates((previous) => ({
          ...previous,

          [tab]: {
            ...previous[tab],

            errors: Object.fromEntries(
              error.errors.map((entry) => [
                entry.field.replace(/^query\./, ""),
                entry.message,
              ]),
            ),
          },
        }));
      }
    },
    [changeLocation, tab, setNotice, setStates],
  );

  const loadEmployees = useCallback(
    (signal: AbortSignal) => getEmployees(session.accessToken, signal),
    [session.accessToken],
  );

  const employees = useReportQuery(
    identity + ":report-employees",
    loadEmployees,
    tab === "sales" || tab === "cancellations",
  );

  const loadAreas = useCallback(
    (signal: AbortSignal) =>
      getPreparationAreas(session.accessToken, signal, {
        ...(locationId ? { locationId } : {}),
        activeOnly: true,
      }),
    [session.accessToken, locationId],
  );

  const areas = useReportQuery(
    identity + ":report-areas:" + (locationId || "all"),
    loadAreas,
    tab === "kitchen",
    handleError,
  );

  const load = useCallback(
    async (signal: AbortSignal) => {
      switch (tab) {
        case "waste":
          return { tab, data: null } as const;
        case "conversion":
          return {
            tab,
            data: await getPublicMenuConversion(
              session,
              locationId,
              active.applied,
              signal,
            ),
          } as const;
        case "summary":
          return {
            tab,
            data: await getOverview(session, locationId, signal),
          } as const;

        case "sales":
          return {
            tab,
            data: await getSalesReport(
              session,
              locationId,
              active.applied,
              active.page,
              signal,
              active.pageSize,
              {
                productPage: active.productPage,
                productPageSize: active.productPageSize,
              },
            ),
          } as const;

        case "cancellations":
          return {
            tab,
            data: await getCancellationReport(
              session,
              locationId,
              active.applied,
              active.page,
              signal,
              active.pageSize,
            ),
          } as const;

        case "kitchen":
          return {
            tab,
            data: await getKitchenReport(
              session,
              locationId,
              active.applied,
              signal,
            ),
          } as const;
      }
    },
    [
      tab,
      session,
      locationId,
      active.applied,
      active.page,
      active.pageSize,
      active.productPage,
      active.productPageSize,
    ],
  );

  const key = JSON.stringify([
    "report",
    identity,
    tab,
    locationId || "all",
    active.applied,
    active.page,
    active.pageSize,
    active.productPage,
    active.productPageSize,
  ]);

  // El orden y la paginación actualizan el mismo alcance sin desmontarlo.
  // Cambiar filtros, sede o usuario sigue ocultando los resultados anteriores.
  const report = useReportQuery(
    key,
    load,
    tab !== "waste",
    handleError,
    tab === "sales"
      ? JSON.stringify([
          identity,
          locationId,
          { ...active.applied, productSort: undefined },
        ])
      : undefined,
  );

  const optionFilters = {
    from: active.draft.from,
    to: active.draft.to,
    serviceType: active.draft.serviceType,
    sourceChannel: active.draft.sourceChannel,
    openedByMembershipId: active.draft.openedByMembershipId,
    categoryId: "",
    productId: "",
    productSort: "QUANTITY" as const,
  };
  const optionKey = JSON.stringify([identity, locationId, optionFilters]);
  const loadOptions = useCallback(
    (signal: AbortSignal) =>
      getSalesReportFilterOptions(
        session,
        locationId,
        {
          from: active.draft.from,
          to: active.draft.to,
          serviceType: active.draft.serviceType,
          sourceChannel: active.draft.sourceChannel,
          openedByMembershipId: active.draft.openedByMembershipId,
          categoryId: "",
          productId: "",
          productSort: "QUANTITY",
        },
        signal,
      ),
    [
      session,
      locationId,
      active.draft.from,
      active.draft.to,
      active.draft.serviceType,
      active.draft.sourceChannel,
      active.draft.openedByMembershipId,
    ],
  );
  const salesOptions = useReportQuery(
    "sales-filter-options:" + optionKey,
    loadOptions,
    tab === "sales" && filterSchema.safeParse(active.draft).success,
  );

  function update(patch: Partial<FilterState>) {
    setStates((previous) => ({
      ...previous,
      [tab]: {
        ...previous[tab],
        ...patch,
      },
    }));
  }

  function apply(draft: Filters) {
    const parsed = filterSchema.safeParse(draft);

    if (!parsed.success) {
      update({
        draft,
        errors: Object.fromEntries(
          parsed.error.issues.map((issue) => [
            String(issue.path[0]),
            issue.message,
          ]),
        ),
      });

      return;
    }

    const selectedArea = parsed.data.preparationAreaId;

    if (
      tab === "kitchen" &&
      selectedArea &&
      !areas.data?.some(
        (area) =>
          area.id === selectedArea &&
          (!locationId ||
            area.locations.some((location) => location.id === locationId)),
      )
    ) {
      update({
        draft,
        errors: {
          preparationAreaId:
            "Selecciona un área disponible para esta ubicación.",
        },
      });

      return;
    }

    setOrder(null);

    update({
      draft: parsed.data,
      applied: parsed.data,
      page: 1,
      productPage: 1,
      errors: {},
    });
  }

  const selectedLocation = locations.options.find(
    (location) => location.id === locationId,
  );

  const scope = useMemo(
    () =>
      order
        ? {
            businessId: session.business.id,
            location: {
              id: order.locationId,
              name: order.locationName,
              code: order.locationCode,
            },
          }
        : null,
    [order, session.business.id],
  );

  const formatAmount = useCallback(
    (value: string) => amount(value, currency),
    [currency],
  );

  const formatDate = useCallback(
    (value: string) => dateTime(value, timezone),
    [timezone],
  );

  return (
    <div
      className={
        tab === "conversion" ? "rp-page rp-conversion-page" : "rp-page"
      }
    >
      <div className="rp-toolbar">
        <nav className="rp-tabs" aria-label="Informes">
          {tabs
            .filter((item) =>
              item.id === "waste"
                ? hasPermission(session, "inventory.reports.read")
                : admin || item.id === "sales" || item.id === "conversion",
            )
            .map((item) => (
              <button
                type="button"
                key={item.id}
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => {
                  setTab(item.id);
                  setOrder(null);
                }}
              >
                {item.label}
              </button>
            ))}
        </nav>

        {tab !== "waste" && (
          <SelectField
            label="Ubicación"
            value={locationId}
            disabled={locations.loading}
            options={[
              ...(globalLocations
                ? [
                    {
                      value: "",
                      label: "Todas las ubicaciones",
                    },
                  ]
                : []),
              ...locations.options.map((location) => ({
                value: location.id,
                label: location.name + " · " + location.code,
              })),
            ]}
            onValueChange={(id) => {
              setNotice("");
              changeLocation(id);
            }}
          />
        )}
      </div>
      {tab !== "waste" && (
        <p className="rp-muted">
          {locationId
            ? selectedLocation
              ? selectedLocation.name + " · " + selectedLocation.code
              : "Ubicación seleccionada"
            : "Todas las ubicaciones"}
        </p>
      )}
      {locations.error && (
        <Alert>
          {locations.error}

          <Button variant="soft" onClick={locations.retry}>
            Reintentar ubicaciones
          </Button>
        </Alert>
      )}
      {notice && <Notice>{notice}</Notice>}
      {tab !== "summary" && tab !== "waste" && (
        <>
          <ReportFilters
            extraActions={
              tab === "sales" ? (
                <SalesExportButton
                  key={JSON.stringify([
                    session.business.id,
                    locationId,
                    active.applied,
                  ])}
                  session={session}
                  locationId={locationId}
                  filters={active.applied}
                  disabled={
                    report.loading ||
                    !!report.error ||
                    report.data?.tab !== "sales"
                  }
                />
              ) : undefined
            }
            tab={tab}
            timeZone={timezone}
            draft={active.draft}
            errors={active.errors}
            employees={(employees.data ?? []).map((employee) => ({
              value: employee.membershipId,
              label:
                employee.fullName +
                (!employee.isActive || !employee.membershipIsActive
                  ? " (inactivo)"
                  : ""),
            }))}
            areas={(areas.data ?? []).map((area) => ({
              value: area.id,
              label: locationId
                ? area.name
                : area.name +
                  " · " +
                  area.locations
                    .filter(
                      (location) => location.locationType === "POINT_OF_SALE",
                    )
                    .map(
                      (location) => location.name + " (" + location.code + ")",
                    )
                    .join(", "),
            }))}
            employeesLoading={employees.loading || !!employees.error}
            areasLoading={areas.loading || !!areas.error}
            categories={(salesOptions.data?.categories ?? []).map(
              (category) => ({
                value: category.id,
                label: category.name,
              }),
            )}
            products={productFilterOptions(
              salesOptions.data,
              active.draft.categoryId,
            )}
            productsLoading={salesOptions.loading || !!salesOptions.error}
            onChange={(field, value) =>
              update({
                draft:
                  tab === "sales"
                    ? changeSalesFilter(
                        active.draft,
                        field,
                        value,
                        salesOptions.data,
                      )
                    : {
                        ...active.draft,
                        [field]: value,
                      },
                errors: {},
              })
            }
            onApply={() => apply(active.draft)}
            onClear={() =>
              apply({
                ...initialFilters(timezone),
                from: active.draft.from,
                to: active.draft.to,
              })
            }
            onShortcut={(shortcut) =>
              apply({
                ...active.draft,
                ...dateRange(timezone, shortcut),
              })
            }
          />

          {tab === "sales" && salesOptions.error && (
            <Alert>
              {reportError(salesOptions.error)}
              <Button variant="soft" onClick={salesOptions.retry}>
                Reintentar categorías y productos
              </Button>
            </Alert>
          )}

          {(tab === "sales" || tab === "cancellations") && employees.error && (
            <Alert>
              {reportError(employees.error)}

              <Button variant="soft" onClick={employees.retry}>
                Reintentar empleados
              </Button>
            </Alert>
          )}

          {tab === "kitchen" && (
            <>
              {!locationId && (
                <Notice>
                  Las áreas pueden estar asignadas a varias sedes. Sus nombres
                  indican las ubicaciones asociadas.
                </Notice>
              )}

              {areas.error && (
                <Alert>
                  {reportError(areas.error)}

                  <Button variant="soft" onClick={areas.retry}>
                    Reintentar áreas
                  </Button>
                </Alert>
              )}
            </>
          )}
        </>
      )}
      {tab === "waste" && <WasteReport session={session} timezone={timezone} />}
      {report.loading && !report.data && <ReportSkeleton />}
      {report.loading && report.data?.tab === "sales" && (
        <p role="status" className="rp-sales-refresh">
          Actualizando ventas…
        </p>
      )}
      {report.error && (
        <Alert>
          <p>{reportError(report.error)}</p>

          {report.error.errors.length > 0 && (
            <ul>
              {report.error.errors.map((entry, index) => (
                <li key={entry.field + index}>{entry.message}</li>
              ))}
            </ul>
          )}

          {report.error.status !== 401 && report.error.status !== 403 && (
            <Button variant="soft" onClick={report.retry}>
              Reintentar
            </Button>
          )}
        </Alert>
      )}

      {report.data?.tab === "conversion" && (
        <PublicMenuConversion data={report.data.data} />
      )}
      {report.data?.tab === "summary" && <Overview data={report.data.data} />}
      {report.data?.tab === "sales" && (
        <SalesView
          busy={report.loading}
          data={report.data.data}
          session={session}
          filters={active.applied}
          employeeLabel={
            employees.data?.find(
              (employee) =>
                employee.membershipId === active.applied.openedByMembershipId,
            )?.fullName
          }
          onOrder={setOrder}
          onPage={(page) => update({ page })}
          onPageSizeChange={(pageSize) => update({ page: 1, pageSize })}
          onProductPage={(productPage) => update({ productPage })}
          onProductPageSize={(productPageSize) =>
            update({ productPage: 1, productPageSize })
          }
          onProductSort={(productSort) => {
            setOrder(null);
            update({
              applied: { ...active.applied, productSort },
              draft: { ...active.draft, productSort },
              page: 1,
              productPage: 1,
            });
          }}
        />
      )}
      {report.data?.tab === "cancellations" && (
        <CancellationsView
          data={report.data.data}
          onOrder={setOrder}
          onPage={(page) => update({ page })}
          onPageSizeChange={(pageSize) => update({ page: 1, pageSize })}
        />
      )}
      {report.data?.tab === "kitchen" && (
        <KitchenView data={report.data.data} />
      )}
      {report.data?.data && (
        <footer className="rp-footer">
          <span>
            Actualizado:{" "}
            {dateTime(
              report.data.data.generatedAt,
              report.data.data.business.timezone,
            )}
          </span>

          <Button variant="soft" size="sm" onClick={report.retry}>
            Actualizar
          </Button>
        </footer>
      )}
      {order && scope && (
        <HistoryOrderDetail
          row={{
            id: order.orderId,
            serviceType: order.serviceType,
            restaurantTableId: order.restaurantTableId,
            restaurantTableName: order.restaurantTableName,
            restaurantTableCode: order.restaurantTableCode,
          }}
          token={session.accessToken}
          scope={scope}
          readOnly
          formatAmount={formatAmount}
          formatDate={formatDate}
          onClose={() => setOrder(null)}
          onLocationLost={setNotice}
          context={
            order.event && (
              <div className="rp-event">
                <h3>Evento de cancelación seleccionado</h3>

                <dl>
                  <div>
                    <dt>Producto</dt>
                    <dd>{order.event.productName}</dd>
                  </div>

                  <div>
                    <dt>Tipo</dt>
                    <dd>{eventLabels[order.event.eventType]}</dd>
                  </div>

                  <div>
                    <dt>Cantidad cancelada</dt>
                    <dd>{number(order.event.cancelledQuantity)}</dd>
                  </div>

                  <div>
                    <dt>Cantidad restante</dt>
                    <dd>{order.event.remainingQuantity ?? "—"}</dd>
                  </div>

                  <div>
                    <dt>Motivo</dt>
                    <dd>{order.event.reason || "—"}</dd>
                  </div>

                  <div>
                    <dt>Responsable</dt>
                    <dd>{order.event.cancelledByName}</dd>
                  </div>

                  <div>
                    <dt>Fecha</dt>
                    <dd>{formatDate(order.event.cancelledAt)}</dd>
                  </div>
                </dl>
              </div>
            )
          }
        />
      )}
    </div>
  );
}
