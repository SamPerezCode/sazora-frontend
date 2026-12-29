// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  session: {
    user: { id: "1" },
    business: { id: "1" },
    membership: { id: "2" },
    accessToken: "token",
    authorization: {
      permissions: [],
      locationAccess: { hasGlobalAccess: true },
    },
    locationAccess: { hasGlobalAccess: true },
  },
  data: null as unknown,
  confirm: vi.fn(),
  advance: vi.fn(),
  getOrder: vi.fn(),
  prepare: vi.fn(),
  complete: vi.fn(),
  checkout: vi.fn(),
  quick: vi.fn(),
  journal: vi.fn(),
}));
vi.mock("../src/app/layout/shell-context", () => ({
  useAppShell: () => ({
    session: m.session,
    settings: { data: { currencyCode: "COP" } },
  }),
}));
vi.mock("../src/components/layout/BottomSheet", () => ({
  BottomSheet: ({
    children,
    title,
  }: {
    children: ReactNode;
    title: string;
  }) => (
    <section role="dialog" aria-label={title}>
      {children}
    </section>
  ),
}));
vi.mock("../src/features/cash/hooks/useCashResource", () => ({
  useCashResource: () => ({
    data: m.data,
    loading: false,
    error: null,
    reload: vi.fn(),
  }),
}));
vi.mock("../src/features/auth/utils/permissions", () => ({
  hasPermission: () => true,
  hasEveryPermission: () => true,
  canAccessKitchenDashboard: () => true,
}));
vi.mock("../src/features/sales/hooks/useCheckoutMutation", () => ({
  useCheckoutMutation: () => ({
    confirm: m.confirm,
    busy: false,
    error: "",
    review: false,
    uncertain: false,
    closed: false,
    sale: null,
  }),
}));
vi.mock("../src/features/printing/services/sale-auto-print.service", () => ({
  readSaleAutoPrint: () => null,
  readSaleReceiptChoice: () => true,
  prepareSaleAutoPrint: m.prepare,
  completeSaleAutoPrint: m.complete,
}));
vi.mock("../src/features/sales/services/checkout.service", () => ({
  readCheckout: vi.fn(),
  submitPrepaidCheckout: m.checkout,
  cachedPrepaidSale: () => null,
}));
vi.mock("../src/features/sales/services/sales.service", () => ({
  getOrder: m.getOrder,
}));
vi.mock("../src/features/sales/services/quick-sale.service", () => ({
  advanceQuickSale: m.quick,
  recoverQuickSale: vi.fn(),
  quickSaleLabel: () => "Entregada",
}));
vi.mock("../src/features/sales/hooks/usePublicOrders", () => ({
  useRemote: () => ({ data: null, loading: false, reload: vi.fn() }),
  message: (e: Error) => e.message,
}));
vi.mock("../src/features/sales/services/advance-payment.service", () => ({
  usesCoordinatedAdvance: (_o: unknown, quick: boolean) => !quick,
  readAdvanceJournal: m.journal,
  submitAdvancePayment: m.advance,
  advanceMessage: () => "Pago verificado",
  discardRejectedAdvance: vi.fn(),
  recoverAdvancePayment: vi.fn(),
}));
vi.mock("../src/features/sales/utils/checkout-calculation", () => ({
  newPayment: () => ({
    key: "1",
    paymentMethodId: "1",
    amount: "1000",
    tenderedAmount: "1000",
    reference: "",
    notes: "",
  }),
  decimal: () => "1000.00",
  calculateCheckout: () => ({
    valid: true,
    error: "",
    paid: 100000n,
    remaining: 0n,
    change: 0n,
    payments: [
      { paymentMethodId: "1", amount: "1000.00", reference: null, notes: null },
    ],
  }),
}));
vi.mock("../src/features/sales/components/CheckoutPayment", () => ({
  CheckoutPayment: () => null,
}));
vi.mock("../src/features/sales/components/PreorderPaymentFields", () => ({
  PreorderPaymentFields: () => null,
}));
import { CheckoutDialog } from "../src/features/sales/components/CheckoutDialog";
import { PreorderPaymentDialog } from "../src/features/sales/components/PreorderPaymentDialog";
import { QuickSaleActions } from "../src/features/sales/components/QuickSaleActions";
import { PickupSaleFinalizeButton } from "../src/features/sales/components/PickupSaleFinalizeButton";
import type { Order } from "../src/features/sales/schemas/sales.schema";
import type { SalesResource } from "../src/features/sales/hooks/useSales";
let host: HTMLDivElement, root: Root;
const scope = {
  businessId: "1",
  location: { id: "3", name: "Sede", code: "POS" },
};
const order = {
  id: "50",
  businessId: "1",
  locationId: "3",
  location: { name: "Sede" },
  status: "DELIVERED",
  paymentStatus: "VERIFIED",
  serviceType: "TAKEAWAY",
  sourceChannel: "PUBLIC_MENU",
  total: "1000.00",
  items: [],
  fulfillmentSummary: {
    requiresPreparation: false,
    readyToServeUnitCount: 1,
    prepareToOrderUnitCount: 0,
  },
  kitchenWorkflowMode: "PRINT_ONLY",
} as unknown as Order;
const resource = {
  busy: false,
  loading: false,
  uncertain: false,
  accessLost: false,
  error: null,
  paymentOperation: async (work: () => Promise<unknown>) => work(),
  kitchenSettings: { data: { workflowMode: "PRINT_ONLY" } },
  retry: vi.fn(),
  printing: { remember: vi.fn(), restore: vi.fn() },
} as unknown as SalesResource;
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  m.journal.mockReturnValue(null);
  m.getOrder.mockResolvedValue(order);
  m.prepare.mockResolvedValue(undefined);
  m.complete.mockResolvedValue("");
  m.checkout.mockResolvedValue({ id: "60" });
  m.quick.mockResolvedValue({});
  m.advance.mockResolvedValue({});
  m.data = {
    order: { ...order, serviceType: "TABLE" },
    methods: [],
    sessions: [
      { id: "5", cashRegister: { name: "Caja" }, currencyCode: "COP" },
    ],
    batch: null,
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
async function render(node: ReactNode) {
  await act(async () => root.render(<MemoryRouter>{node}</MemoryRouter>));
}
async function click(text: string) {
  const button = [...host.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text,
  );
  expect(button, "Missing button " + text).toBeTruthy();
  await act(async () => button!.click());
}
async function uncheck() {
  const checkbox = host.querySelector<HTMLInputElement>(
    'label.receipt-print-choice input[type="checkbox"]',
  );
  expect(checkbox?.checked).toBe(true);
  await act(async () => checkbox!.click());
  expect(checkbox?.checked).toBe(false);
}
it("table checkout offers no-print and passes the choice separately from payment data", async () => {
  await render(
    <CheckoutDialog
      orderId="50"
      locationId="3"
      onClose={() => {}}
      onRecorded={() => {}}
    />,
  );
  await uncheck();
  expect(host.textContent).toContain("Confirmar cobro y cerrar sin imprimir");
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(m.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ orderId: "50", cashSessionId: "5" }),
    false,
  );
});
it.each(["TAKEAWAY", "DELIVERY"] as const)(
  "advance %s exposes the choice before payment confirmation",
  async (serviceType) => {
    const pending = {
      ...order,
      serviceType,
      status: "OPEN",
      paymentStatus: "PENDING",
    } as Order;
    m.getOrder.mockResolvedValue(pending);
    await render(
      <PreorderPaymentDialog
        mode="pay"
        order={pending}
        scope={scope}
        resource={resource}
        onClose={() => {}}
      />,
    );
    await uncheck();
    await click("Confirmar pago sin imprimir recibo");
    expect(m.advance).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ printReceipt: false, cashSessionId: "5" }),
    );
  },
);
it("quick sale asks before the last step and sends no-print to its service", async () => {
  await render(
    <QuickSaleActions
      order={{ ...order, sourceChannel: "IN_PERSON" }}
      scope={scope}
      resource={resource}
      onNew={() => {}}
    />,
  );
  expect(host.querySelector('input[type="checkbox"]')).toBeNull();
  await click("Finalizar venta");
  expect(m.quick).not.toHaveBeenCalled();
  await uncheck();
  await click("Finalizar venta sin imprimir recibo");
  expect(m.quick.mock.calls[0][7]).toBe(false);
  expect(m.quick.mock.calls[0][3]).toBe("finish");
});
it.each(["TAKEAWAY", "DELIVERY"] as const)(
  "delivered %s can finalize without a receipt and still records its sale",
  async (serviceType) => {
    const current = { ...order, serviceType };
    m.getOrder.mockResolvedValue(current);
    await render(
      <PickupSaleFinalizeButton
        order={current}
        scope={scope}
        disabled={false}
        refresh={() => {}}
        onFinalized={() => {}}
      />,
    );
    await click("Finalizar venta");
    expect(m.checkout).not.toHaveBeenCalled();
    await uncheck();
    await click("Finalizar venta sin imprimir recibo");
    expect(m.prepare).toHaveBeenCalledWith(
      expect.anything(),
      "3",
      "50",
      undefined,
      false,
    );
    expect(m.checkout).toHaveBeenCalledOnce();
    expect(m.complete).toHaveBeenCalledOnce();
  },
);

it("quick checkout shows a checked kitchen choice beside preparation, without a new modal", async () => {
  const current = {
    ...order,
    sourceChannel: "IN_PERSON",
    status: "OPEN",
    fulfillmentSummary: {
      requiresPreparation: true,
      readyToServeUnitCount: 0,
      prepareToOrderUnitCount: 1,
    },
  } as Order;
  await render(
    <QuickSaleActions
      order={current}
      scope={scope}
      resource={resource}
      onNew={() => {}}
    />,
  );
  const checkbox = host.querySelector<HTMLInputElement>(
    "label.kitchen-print-choice input",
  );
  expect(checkbox?.checked).toBe(true);
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => checkbox!.click());
  expect(checkbox?.checked).toBe(false);
  await click("Enviar a preparación sin imprimir comanda");
  expect(m.quick.mock.calls[0][3]).toBe("prepare");
  expect(host.querySelector('[role="dialog"]')).toBeNull();
});
it.each(["TAKEAWAY", "DELIVERY"] as const)(
  "%s payment keeps the two print choices independent",
  async (serviceType) => {
    const pending = {
      ...order,
      serviceType,
      status: "OPEN",
      paymentStatus: "PENDING",
    } as Order;
    m.getOrder.mockResolvedValue(pending);
    await render(
      <PreorderPaymentDialog
        mode="pay"
        order={pending}
        scope={scope}
        resource={resource}
        onClose={() => {}}
      />,
    );
    const kitchen = host.querySelector<HTMLInputElement>(
      "label.kitchen-print-choice input",
    );
    const receipt = host.querySelector<HTMLInputElement>(
      "label.receipt-print-choice input",
    );
    expect(kitchen?.checked).toBe(true);
    expect(receipt?.checked).toBe(true);
    await act(async () => kitchen!.click());
    expect(receipt?.checked).toBe(true);
    await click("Confirmar pago");
    expect(m.advance).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ printKitchen: false, printReceipt: true }),
    );
  },
);
