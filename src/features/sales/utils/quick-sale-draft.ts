import { z } from "zod";
import type {
  LocalOrderDraft,
  OrderInput,
} from "../schemas/sales.schema";

export type QuickSaleCustomerValue = Pick<
  OrderInput,
  "customerName" | "customerPhone" | "customerEmail" | "notes"
>;

const customerSchema = z.object({
  customerName: z.string().trim().max(150, "Máximo 150 caracteres."),

  customerPhone: z
    .string()
    .trim()
    .max(30, "Máximo 30 caracteres.")
    .refine(
      (value) => !value || /^\+?[0-9\s()-]+$/.test(value),
      "Usa números, espacios, paréntesis, guiones y un + inicial."
    ),

  customerEmail: z
    .string()
    .trim()
    .max(254, "Máximo 254 caracteres.")
    .refine(
      (value) => !value || z.email().safeParse(value).success,
      "Escribe un correo electrónico válido."
    ),

  notes: z.string().trim().max(500, "Máximo 500 caracteres."),
});

export function quickSaleCustomerErrors(
  value: QuickSaleCustomerValue
) {
  const result = customerSchema.safeParse({
    customerName: value.customerName ?? "",
    customerPhone: value.customerPhone ?? "",
    customerEmail: value.customerEmail ?? "",
    notes: value.notes ?? "",
  });

  const errors: Partial<
    Record<keyof QuickSaleCustomerValue, string>
  > = {};

  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = issue.path[0] as keyof QuickSaleCustomerValue;
      errors[field] ??= issue.message;
    }
  }

  return errors;
}

export function hasQuickSaleDraftContent(
  draft: LocalOrderDraft
): boolean {
  if (Object.keys(draft.items).length > 0) return true;

  if (
    draft.serviceType !== "TAKEAWAY" ||
    draft.sourceChannel !== "IN_PERSON"
  ) {
    return false;
  }

  return [
    draft.customerName,
    draft.customerPhone,
    draft.customerEmail,
    draft.notes,
  ].some((value) => !!value?.trim());
}
