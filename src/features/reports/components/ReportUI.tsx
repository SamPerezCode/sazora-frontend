import { Children, useId, useState, type ReactNode } from "react";
import { Info } from "lucide-react";

import { Pagination } from "../../../components/ui/Pagination";

import type { Pagination as ReportPagination } from "../schemas/reports.schema";

export function Panel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rp-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="rp-notice">
      <Info size={16} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rp-empty" role="status">
      {children}
    </p>
  );
}

export function Metrics({
  items,
}: {
  items: {
    label: string;
    value: ReactNode;
    help?: string;
  }[];
}) {
  return (
    <div className="rp-metrics">
      {items.map((item) => (
        <div className="rp-card rp-metric" key={item.label}>
          <span>{item.label}</span>
          <strong>{item.value}</strong>
          {item.help && <small>{item.help}</small>}
        </div>
      ))}
    </div>
  );
}

export function Ranking({
  items,
}: {
  items: {
    id: string;
    label: string;
    value: number;
    display: string;
    help: string;
  }[];
}) {
  const maximum = Math.max(1, ...items.map((item) => item.value));

  return items.length ? (
    <ReportList className="rp-ranking">
      {items.map((item) => (
        <li key={item.id}>
          <div>
            <span>{item.label}</span>
            <span>{item.display}</span>
          </div>

          <div className="rp-track" aria-hidden="true">
            <span
              style={{
                width: `${Math.max(
                  0,
                  (item.value / maximum) * 100
                )}%`,
              }}
            />
          </div>

          <small>{item.help}</small>
        </li>
      ))}
    </ReportList>
  ) : (
    <Empty>Sin registros para este período.</Empty>
  );
}

export function DataTable({
  headers,
  children,
  paginate = true,
}: {
  headers: string[];
  children: ReactNode;
  paginate?: boolean;
}) {
  return (
    <ReportCollection
      paginate={paginate}
      render={(rows, id) => (
        <div
          id={id}
          className="rp-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Tabla del informe"
        >
          <table className="rp-table">
            <thead>
              <tr>
                {headers.map((header) => (
                  <th key={header} scope="col">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>{rows}</tbody>
          </table>
        </div>
      )}
    >
      {children}
    </ReportCollection>
  );
}

function ReportCollection({
  children,
  render,
  paginate = true,
}: {
  children: ReactNode;
  render: (rows: ReactNode, id: string) => ReactNode;
  paginate?: boolean;
}) {
  const id = useId();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const rows = Children.toArray(children);
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(rows.length / pageSize))
  );
  return (
    <>
      {render(
        paginate
          ? rows.slice((current - 1) * pageSize, current * pageSize)
          : rows,
        id
      )}
      {paginate && (
        <Pagination
          page={current}
          pageSize={pageSize}
          totalItems={rows.length}
          itemLabel="registros"
          controlsId={id}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}
    </>
  );
}

export function ReportList({
  children,
  className = "rp-list",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <ReportCollection
      render={(rows, id) => (
        <ul id={id} className={className}>
          {rows}
        </ul>
      )}
    >
      {children}
    </ReportCollection>
  );
}

export function Pager({
  pagination: p,
  onPage,
  onPageSizeChange,
  itemLabel = "registros",
}: {
  pagination: ReportPagination;
  onPage: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  itemLabel?: string;
}) {
  return (
    <Pagination
      page={p.page}
      pageSize={p.pageSize}
      totalItems={p.total}
      itemLabel={itemLabel}
      pageSizeOptions={onPageSizeChange ? undefined : [p.pageSize]}
      onPageChange={onPage}
      onPageSizeChange={onPageSizeChange ?? (() => {})}
    />
  );
}

export function ReportSkeleton() {
  return (
    <div
      className="rp-skeleton"
      role="status"
      aria-label="Cargando informe"
    >
      <div className="rp-metrics" aria-hidden="true">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} />
        ))}
      </div>

      <div className="rp-grid" aria-hidden="true">
        <div />
        <div />
      </div>
    </div>
  );
}
