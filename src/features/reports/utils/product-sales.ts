import type {
  ReportFilters,
  SalesReportOptions,
  SalesFilters,
  ProductSalesRow,
} from "../schemas/reports.schema";

export function productFilterOptions(
  options: SalesReportOptions | null,
  categoryId: string
) {
  const byId = new Map<string, { value: string; label: string }>();
  for (const product of options?.products ?? []) {
    if (
      (!categoryId || product.categoryId === categoryId) &&
      !byId.has(product.id)
    )
      byId.set(product.id, {
        value: product.id,
        label: product.name,
      });
  }
  return [...byId.values()];
}
export function changeSalesFilter(
  draft: ReportFilters,
  field: keyof ReportFilters,
  value: string,
  options: SalesReportOptions | null
): ReportFilters {
  const next = { ...draft, [field]: value };
  if (
    field === "categoryId" &&
    draft.productId &&
    !productFilterOptions(options, value).some(
      (product) => product.value === draft.productId
    )
  )
    next.productId = "";
  return next;
}
export function productDetailFilters(
  filters: SalesFilters,
  row: ProductSalesRow
): SalesFilters {
  return {
    ...filters,
    productId: row.productId,
    categoryId: row.categoryId ?? "",
  };
}

// Redondeo exclusivamente visual a centavos, sin pasar los decimales por Number.
export function salesAmount(value: string, currency: string) {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  const cents =
    BigInt(whole) * 100n +
    BigInt((fraction + "00").slice(0, 2)) +
    (Number(fraction[2] ?? "0") >= 5 ? 1n : 0n);
  const integer = cents / 100n;
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(
      negative && cents ? (integer ? -integer : -0) : integer
    )
    .map((part) =>
      part.type === "fraction"
        ? (cents % 100n).toString().padStart(2, "0")
        : part.value
    )
    .join("");
}
