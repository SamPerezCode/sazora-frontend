// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { reportSession } from "./fixtures/product-sales-report";
import type { AuthSession } from "../src/features/auth/types/auth.types";
import type {
  CashMovement,
  Reconciliation,
} from "../src/features/cash/schemas/cash.schema";
const state = vi.hoisted(() => ({
  session: null as AuthSession | null,
  read: vi.fn(),
}));
vi.mock("../src/app/layout/shell-context", () => ({
  useAppShell: () => ({
    session: state.session,
    settings: { data: { timezone: "America/Bogota" } },
  }),
}));
vi.mock(
  "../src/features/cash/services/cash-close.service",
  async (original) => ({
    ...(await original<object>()),
    readCloseReconciliation: state.read,
  }),
);
import {
  CashSummary,
  CashMovements,
  CashPaymentMethods,
} from "../src/features/cash/components/CashPanels";
import {
  CashCountPanel,
  CashOtherPayments,
} from "../src/features/cash/components/CashCountPanel";
import { CashSessionDetail } from "../src/features/cash/components/CashSessionDetail";
import { cashActivityRows } from "../src/features/cash/utils/cash-activity";
import { cashResourceScope } from "../src/features/cash/utils/cash-resource-scope";
import { countPreview } from "../src/features/cash/utils/cash-count";
const employee = { membershipId: "4", fullName: "Fictional operator" };
const data: Reconciliation = {
  cashSession: {
    id: "6",
    businessId: "1",
    cashRegisterId: "1",
    status: "OPEN",
    currencyCode: "COP",
    openedBy: employee,
    closedBy: null,
    openingCashAmount: "50000",
    expectedCashAmount: null,
    countedCashAmount: null,
    differenceAmount: null,
    openingNotes: "Test opening",
    closingNotes: null,
    openedAt: "2026-12-25T10:00:00.000Z",
    closedAt: null,
    cashRegister: {
      id: "1",
      businessId: "1",
      locationId: "2",
      code: "TEST",
      name: "Caja de prueba",
      isActive: true,
      location: {
        id: "2",
        code: "TEST",
        name: "Sede ficticia",
        isActive: true,
        isSalesLocation: true,
      },
    },
  },
  movements: {
    openingCashAmount: "50000",
    manualIncomeAmount: "0",
    cashSaleAmount: "11300",
    withdrawalAmount: "0",
    expenseAmount: "0",
    cashRefundAmount: "0",
    adjustmentInAmount: "0",
    adjustmentOutAmount: "0",
    movementNetAmount: "11300",
    calculatedExpectedCashAmount: "61300",
  },
  commercial: {
    grossSaleCount: 3,
    voidedSaleCount: 0,
    refundCount: 0,
    grossSaleAmount: "32700",
    voidedSaleAmount: "0",
    refundedAmount: "0",
    netCommercialAmount: "32700",
  },
  paymentMethods: [
    {
      paymentMethodCode: "CASH",
      paymentMethodName: "Efectivo",
      paymentType: "CASH",
      receivedAmount: "11300",
      voidedAmount: "0",
      refundedAmount: "0",
      netAmount: "11300",
    },
    {
      paymentMethodCode: "BANK",
      paymentMethodName: "Transferencia",
      paymentType: "BANK_TRANSFER",
      receivedAmount: "21400",
      voidedAmount: "0",
      refundedAmount: "0",
      netAmount: "21400",
    },
  ],
  paymentActivity: [
    {
      id: "ORDER_PAYMENT:2",
      kind: "RECEIPT",
      paymentMethodCode: "BANK",
      paymentMethodName: "Transferencia",
      paymentType: "BANK_TRANSFER",
      amount: "21400",
      reference: "REF-21",
      reason: "Pago del pedido #61",
      sourceType: "ORDER_PAYMENT",
      sourceId: "2",
      occurredAt: "2026-12-25T11:00:00.000Z",
      recordedBy: employee,
      sessionAttribution: "RECORDED",
    },
    {
      id: "ORDER_PAYMENT:1",
      kind: "RECEIPT",
      paymentMethodCode: "CASH",
      paymentMethodName: "Efectivo",
      paymentType: "CASH",
      amount: "11300",
      reference: null,
      reason: "Pago del pedido #61",
      sourceType: "ORDER_PAYMENT",
      sourceId: "1",
      occurredAt: "2026-12-25T10:30:00.000Z",
      recordedBy: employee,
      sessionAttribution: "RECORDED",
    },
  ],
};
const movement: CashMovement = {
  id: "1",
  businessId: "1",
  cashSessionId: "6",
  movementType: "CASH_SALE",
  direction: "IN",
  amount: "11300",
  reason: "Pago del pedido #61",
  reference: null,
  sourceType: "ORDER_PAYMENT",
  sourceId: "1",
  occurredAt: "2026-12-25T10:30:00.000Z",
  recordedBy: employee,
};
let root: Root | undefined;
let host: HTMLDivElement | undefined;
beforeEach(() => {
  state.session = {
    ...reportSession,
    authorization: {
      ...reportSession.authorization,
      permissions: [
        "cash.sessions.read",
        "cash.sessions.close",
        "cash.transactions.create",
      ],
    },
  };
  state.read.mockReset();
  state.read.mockResolvedValue(data);
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});
it("shows every payment method in summary and count, while the physical cash expected remains 61300", () => {
  for (const html of [
    renderToStaticMarkup(<CashSummary data={data} timeZone="America/Bogota" />),
    renderToStaticMarkup(
      <CashCountPanel
        row={data.cashSession}
        data={data}
        timeZone="America/Bogota"
        allowed
        onReview={() => {}}
      />,
    ),
  ]) {
    expect(html).toContain("Transferencia");
    expect(html).toContain("21.400");
    expect(html).toContain("61.300");
    expect(html).toContain("Neto esperado del turno");
  }
  expect(
    countPreview("61300", data.movements.calculatedExpectedCashAmount)
      .difference,
  ).toBe(0n);
  const other = renderToStaticMarkup(<CashOtherPayments data={data} />);
  expect(other).toContain("21.400");
  expect(other).toContain("no se suman al efectivo");
});
it("merges cash and transfer receipts in chronological order without duplicating cash payment snapshots", () => {
  const rows = cashActivityRows([movement], data.paymentActivity);
  expect(rows).toHaveLength(2);
  expect(rows[0].paymentMethodName).toBe("Transferencia");
  expect(rows[1].paymentMethodName).toBe("Efectivo");
  const html = renderToStaticMarkup(
    <CashMovements
      rows={[movement]}
      payments={data.paymentActivity}
      currency="COP"
      timeZone="America/Bogota"
    />,
  );
  expect(html).toContain("Cobro");
  expect(html).toContain("Transferencia");
  expect(html).toContain("REF-21");
  expect(html.match(/11\.300/g)).toHaveLength(1);
});
it("shows noncash voids and refunds as outgoing entries and explicitly labels refunds linked to original advances", () => {
  const payment = {
    ...data.paymentActivity[0],
    id: "ORDER_REFUND:1",
    kind: "REFUND" as const,
    amount: "1000",
    sessionAttribution: "ORIGINAL_PAYMENT" as const,
  };
  const rows = cashActivityRows([], [payment]);
  expect(rows[0].direction).toBe("OUT");
  const html = renderToStaticMarkup(
    <CashMovements
      rows={[]}
      payments={[payment]}
      currency="COP"
      timeZone="America/Bogota"
    />,
  );
  expect(html).toContain("Devolución");
  expect(html).toContain("turno del anticipo original");
});
it("renders empty and closed-turn reconciliation without hiding noncash receipts", () => {
  const empty = renderToStaticMarkup(
    <CashPaymentMethods data={{ ...data, paymentMethods: [] }} />,
  );
  expect(empty).toContain("No hay pagos registrados");
  const closed = {
    ...data.cashSession,
    status: "CLOSED" as const,
    expectedCashAmount: "61300",
    countedCashAmount: "61300",
    differenceAmount: "0",
    closedAt: "2026-12-25T12:00:00.000Z",
    closedBy: employee,
  };
  const html = renderToStaticMarkup(
    <CashCountPanel
      row={closed}
      data={{ ...data, cashSession: closed }}
      timeZone="America/Bogota"
      allowed={false}
      onReview={() => {}}
    />,
  );
  expect(html).toContain("Transferencia");
  expect(html).toContain("Efectivo contado");
  expect(html).toContain("Caja exacta");
});
it("keeps the same scope across token refresh and permission ordering but resets on identity, permissions or shift changes", () => {
  const session = state.session!;
  const a = cashResourceScope(session, "detail:6");
  expect(
    cashResourceScope(
      {
        ...session,
        accessToken: "refreshed",
        authorization: {
          ...session.authorization,
          permissions: [...session.authorization.permissions].reverse(),
        },
      },
      "detail:6",
    ),
  ).toBe(a);
  expect(
    cashResourceScope(
      { ...session, membership: { ...session.membership, id: "99" } },
      "detail:6",
    ),
  ).not.toBe(a);
  expect(
    cashResourceScope(
      {
        ...session,
        authorization: { ...session.authorization, permissions: [] },
      },
      "detail:6",
    ),
  ).not.toBe(a);
  expect(cashResourceScope(session, "detail:7")).not.toBe(a);
});
async function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <CashSessionDetail id="6" back={() => {}} changed={() => {}} />,
    );
  });
  return host;
}
it("keeps the shift, selected tab and count form mounted while refreshing the same session", async () => {
  const node = await mount();
  const tab = [...node.querySelectorAll("button")].find(
    (b) => b.textContent === "Arqueo",
  )!;
  await act(async () => tab.click());
  const count = node.querySelector("input")!;
  const notes = node.querySelector("textarea")!;
  let resolve!: (r: Reconciliation) => void;
  state.read.mockImplementation(
    () =>
      new Promise<Reconciliation>((r) => {
        resolve = r;
      }),
  );
  state.session = { ...state.session!, accessToken: "refreshed" };
  await act(async () =>
    root!.render(
      <CashSessionDetail id="6" back={() => {}} changed={() => {}} />,
    ),
  );
  expect(node.textContent).toContain("Caja de prueba");
  expect(node.textContent).toContain("Transferencia");
  expect(node.querySelector("input")).toBe(count);
  expect(node.querySelector("textarea")).toBe(notes);
  expect(
    [...node.querySelectorAll("button")]
      .find((b) => b.textContent === "Arqueo")
      ?.getAttribute("aria-pressed"),
  ).toBe("true");
  await act(async () =>
    resolve({ ...data, paymentMethods: [...data.paymentMethods] }),
  );
  expect(node.querySelector("input")).toBe(count);
});
it("retains the visible shift after a background failure and prevents previous-user data appearing after scope changes", async () => {
  const node = await mount();
  state.read.mockRejectedValue(new Error("Conexión interrumpida"));
  state.session = { ...state.session!, accessToken: "refreshed" };
  await act(async () =>
    root!.render(
      <CashSessionDetail id="6" back={() => {}} changed={() => {}} />,
    ),
  );
  expect(node.textContent).toContain("Conexión interrumpida");
  expect(node.textContent).toContain("Caja de prueba");
  state.read.mockImplementation(() => new Promise(() => {}));
  state.session = {
    ...state.session!,
    membership: { ...state.session!.membership, id: "99" },
  };
  await act(async () =>
    root!.render(
      <CashSessionDetail id="6" back={() => {}} changed={() => {}} />,
    ),
  );
  expect(node.textContent).not.toContain("Caja de prueba");
});
