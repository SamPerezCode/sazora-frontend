import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthSession } from "../src/features/auth/types/auth.types";

const mocks = vi.hoisted(() => ({
  getOrder: vi.fn(),
  confirm: vi.fn(),
  history: vi.fn(),
  documents: vi.fn(),
  initial: vi.fn(),
  settings: vi.fn(),
  trigger: vi.fn(),
  request: vi.fn(),
  storedSession: vi.fn(),
  addItems: vi.fn(),
  cancelOrder: vi.fn(),
}));

vi.mock("../src/features/sales/services/sales.service", () => ({
  getOrder: mocks.getOrder,
  confirmSalesOrder: mocks.confirm,
  addSalesOrderItems: mocks.addItems,
  cancelOrder: mocks.cancelOrder,
}));
vi.mock("../src/features/sales/services/sales-history.service", () => ({
  getOrderKitchenHistory: mocks.history,
}));
vi.mock("../src/features/kitchen-flow/kitchen-flow.service", () => ({
  createKitchenPrintApi: () => ({
    history: mocks.documents,
    initial: mocks.initial,
  }),
}));
vi.mock(
  "../src/features/printing/services/print-trigger.service",
  async (original) => ({
    ...(await original<object>()),
    getPrintTriggerSettings: mocks.settings,
    requestPrintTrigger: mocks.trigger,
    printTriggerMessage: () => "Pendiente de impresión",
  }),
);
vi.mock("../src/features/auth/utils/permissions", () => ({
  hasEveryPermission: () => true,
}));
vi.mock("../src/features/auth/services/auth-storage", () => ({
  readStoredSession: mocks.storedSession,
}));
vi.mock("../src/features/sales/services/advance-payment.service", () => ({
  getAdvancePayment: async () => null,
  retryAdvancePreparation: vi.fn(),
  advanceMessage: () => "Pago verificado",
}));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
}));

import { confirmPublicOrderWithPrint } from "../src/features/printing/services/public-order-print.service";
import { changeRequest } from "../src/features/sales/services/public-orders.service";
import {
  prepareSaleAutoPrint,
  completeSaleAutoPrint,
  readSaleAutoPrint,
} from "../src/features/printing/services/sale-auto-print.service";
import { supportsSaleAutoPrint } from "../src/features/printing/services/print-order-policy";
import { addItemsWithKitchenPrint } from "../src/features/printing/services/kitchen-addition-print.service";
import { cancelWholeOrderWithPrint } from "../src/features/printing/services/kitchen-cancellation-print.service";
import {
  readKitchenCopy,
  requestKitchenCopy,
} from "../src/features/printing/services/kitchen-copy.service";

const session = {
  user: { id: "1" },
  business: { id: "1" },
  membership: { id: "2" },
  accessToken: "test-token",
} as AuthSession;
const scope = {
  businessId: "1",
  location: { id: "3", name: "Sede", code: "POS" },
};
const order = {
  id: "50",
  businessId: "1",
  locationId: "3",
  sourceChannel: "PUBLIC_MENU",
  serviceType: "TAKEAWAY",
  status: "CONFIRMED",
  paymentStatus: "VERIFIED",
  kitchenWorkflowMode: "PRINT_ONLY",
};
const sale = {
  id: "60",
  orderId: "50",
  businessId: "1",
  locationId: "3",
  status: "COMPLETED",
};
const settings = {
  kitchenAutoPrintEnabled: true,
  kitchenPaperWidth: 80,
  saleReceiptAutoPrintEnabled: true,
  saleReceiptPaperWidth: 80,
};

beforeEach(() => {
  vi.resetAllMocks();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size;
    },
  });
  vi.stubGlobal("window", new EventTarget());
  mocks.storedSession.mockReturnValue(session);
  mocks.settings.mockResolvedValue(settings);
  mocks.getOrder.mockResolvedValue(order);
  mocks.confirm.mockResolvedValue({
    order,
    kitchenTickets: [{ id: "70", currentVersion: 1 }],
  });
  mocks.history.mockResolvedValue({
    orderId: "50",
    tickets: [
      {
        id: "70",
        currentVersion: 1,
        preparationAreaId: "4",
        preparationAreaName: "Barra",
      },
    ],
  });
  mocks.documents.mockResolvedValue([]);
  mocks.initial.mockResolvedValue({
    id: "80",
    kitchenTicketId: "70",
    ticketVersion: 1,
    printType: "INITIAL",
  });
  mocks.trigger.mockResolvedValue({
    outcome: "QUEUED",
    requestKey: "test-key",
    job: { jobId: "test-job", state: "QUEUED" },
  });
});

describe("menú público e impresión automática", () => {
  it("aceptar solo crea el pedido: no confirma, cobra ni imprime", async () => {
    mocks.request.mockResolvedValue({
      status: "success",
      data: { request: { id: "10" }, order },
    });
    await changeRequest(
      "10",
      "accept",
      session.accessToken,
      new AbortController().signal,
    );
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.request.mock.calls[0][0]).toBe(
      "/public-order-requests/10/accept",
    );
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it.each(["TAKEAWAY", "DELIVERY"])(
    "confirma e imprime la comanda pública de %s una vez",
    async (serviceType) => {
      mocks.getOrder
        .mockResolvedValueOnce({ ...order, serviceType, status: "OPEN" })
        .mockResolvedValue({ ...order, serviceType });
      await confirmPublicOrderWithPrint(session, scope, "50");
      expect(mocks.confirm).toHaveBeenCalledOnce();
      expect(mocks.initial).toHaveBeenCalledOnce();
      expect(mocks.trigger).toHaveBeenCalledWith(
        session,
        {
          trigger: "KITCHEN_DOCUMENT",
          paperWidth: 80,
          source: {
            type: "KITCHEN_TICKET_PRINT",
            kitchenTicketId: "70",
            kitchenTicketPrintId: "80",
          },
        },
        expect.any(AbortSignal),
      );
      await confirmPublicOrderWithPrint(session, scope, "50");
      expect(mocks.confirm).toHaveBeenCalledOnce();
      expect(mocks.trigger).toHaveBeenCalledOnce();
    },
  );

  it("recupera una confirmación cuya respuesta se perdió sin repetir /confirm", async () => {
    mocks.getOrder
      .mockResolvedValueOnce({ ...order, status: "OPEN" })
      .mockResolvedValue(order);
    mocks.confirm.mockRejectedValueOnce(new Error("Respuesta perdida"));
    await confirmPublicOrderWithPrint(session, scope, "50");
    expect(mocks.confirm).toHaveBeenCalledOnce();
    expect(mocks.trigger).toHaveBeenCalledOnce();
  });

  it("no envía a cocina un pedido pendiente de pago", async () => {
    mocks.getOrder.mockResolvedValue({
      ...order,
      status: "OPEN",
      paymentStatus: "PENDING",
    });
    await expect(
      confirmPublicOrderWithPrint(session, scope, "50"),
    ).rejects.toThrow("pago verificado");
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("respeta la impresión de cocina desactivada", async () => {
    mocks.settings.mockResolvedValue({
      ...settings,
      kitchenAutoPrintEnabled: false,
    });
    mocks.getOrder
      .mockResolvedValueOnce({ ...order, status: "OPEN" })
      .mockResolvedValue(order);
    await confirmPublicOrderWithPrint(session, scope, "50");
    expect(mocks.confirm).toHaveBeenCalledOnce();
    expect(mocks.initial).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it.each(["TAKEAWAY", "DELIVERY"])(
    "imprime solo la versión afectada por una adición pública %s",
    async (serviceType) => {
      mocks.getOrder.mockResolvedValue({ ...order, serviceType });
      const ticket = {
        id: "70",
        currentVersion: 1,
        preparationAreaId: "4",
        preparationAreaName: "Barra",
        items: [],
        prints: [],
      };
      mocks.history
        .mockResolvedValueOnce({
          kitchenWorkflowMode: "PRINT_ONLY",
          tickets: [ticket],
        })
        .mockResolvedValue({
          kitchenWorkflowMode: "PRINT_ONLY",
          tickets: [
            { ...ticket, currentVersion: 2, items: [{ orderItemId: "90" }] },
            { ...ticket, id: "71", preparationAreaId: "5" },
          ],
        });
      mocks.addItems.mockResolvedValue([{ id: "90" }]);
      mocks.initial.mockResolvedValue({
        id: "81",
        kitchenTicketId: "70",
        ticketVersion: 2,
        printType: "MODIFICATION",
      });
      await addItemsWithKitchenPrint(session, scope, "50", [
        { productId: "1", quantity: 1, notes: null },
      ]);
      expect(mocks.addItems).toHaveBeenCalledOnce();
      expect(mocks.trigger).toHaveBeenCalledOnce();
      expect(mocks.trigger.mock.calls[0][1].source).toEqual({
        type: "KITCHEN_TICKET_PRINT",
        kitchenTicketId: "70",
        kitchenTicketPrintId: "81",
      });
    },
  );

  it.each(["TAKEAWAY", "DELIVERY"])(
    "imprime la cancelación pública %s sin volver a preparar el pedido",
    async (serviceType) => {
      mocks.getOrder.mockResolvedValue({
        ...order,
        serviceType,
        status: "CANCELLED",
        paymentStatus: "REFUNDED",
      });
      mocks.cancelOrder.mockResolvedValue({
        cancellation: {
          cancelledItems: [{ kitchenTicketId: "70", kitchenTicketVersion: 3 }],
        },
      });
      mocks.history.mockResolvedValue({
        kitchenWorkflowMode: "PRINT_ONLY",
        tickets: [
          {
            id: "70",
            currentVersion: 3,
            preparationAreaId: "4",
            preparationAreaName: "Barra",
            items: [{ preparationStatus: "CANCELLED" }],
            prints: [
              {
                id: "82",
                kitchenTicketId: "70",
                ticketVersion: 3,
                printType: "MODIFICATION",
              },
            ],
          },
        ],
      });
      await cancelWholeOrderWithPrint(
        session,
        scope,
        "50",
        "Cancelado por el cliente",
      );
      expect(mocks.cancelOrder).toHaveBeenCalledOnce();
      expect(mocks.trigger).toHaveBeenCalledOnce();
      expect(mocks.trigger.mock.calls[0][1].source.kitchenTicketPrintId).toBe(
        "82",
      );
      expect(mocks.confirm).not.toHaveBeenCalled();
    },
  );

  it.each(["TAKEAWAY", "DELIVERY"])(
    "imprime comprobante al finalizar la venta pública %s",
    async (serviceType) => {
      const closed = {
        ...order,
        serviceType,
        status: "CLOSED",
        paymentStatus: "CONSUMED",
      };
      mocks.request.mockImplementation(async (path: string) => {
        if (path === "/orders/50") return { data: { order: closed } };
        if (path === "/sales/60") return { data: { sale } };
        if (path === "/sales/60/receipt?paperWidth=80")
          return {
            data: {
              currentSaleStatus: "COMPLETED",
              receipt: {
                id: "00000000-0000-4000-8000-000000000001",
                paperWidth: 80,
                business: { id: "1" },
                sale: { id: "60" },
              },
            },
          };
        if (path === "/print-jobs/test-job")
          return {
            data: {
              job: {
                jobId: "test-job",
                businessId: "1",
                locationId: "3",
                state: "EXECUTION_FINISHED",
                source: {
                  type: "SALE_RECEIPT",
                  saleId: "60",
                  receiptId: "00000000-0000-4000-8000-000000000001",
                },
                document: { pdfPageWidthMm: 80 },
              },
            },
          };
        throw new Error("Petición inesperada: " + path);
      });
      await prepareSaleAutoPrint(session, "3", "50");
      await completeSaleAutoPrint(session, "3", "50", sale);
      expect(mocks.trigger).toHaveBeenCalledOnce();
      expect(mocks.trigger.mock.calls[0][1].trigger).toBe("PAID_SALE");
      await completeSaleAutoPrint(session, "3", "50", sale);
      expect(mocks.trigger).toHaveBeenCalledOnce();
      expect(readSaleAutoPrint(session, "3", "50")?.jobState).toBe(
        "EXECUTION_FINISHED",
      );
    },
  );

  it("conserva mesas y caja rápida, sin ampliar a orígenes desconocidos", () => {
    expect(
      supportsSaleAutoPrint({
        serviceType: "TABLE",
        sourceChannel: "IN_PERSON",
      }),
    ).toBe(true);
    expect(
      supportsSaleAutoPrint({
        serviceType: "TAKEAWAY",
        sourceChannel: "IN_PERSON",
      }),
    ).toBe(true);
    expect(
      supportsSaleAutoPrint({
        serviceType: "DELIVERY",
        sourceChannel: "UNKNOWN",
      }),
    ).toBe(false);
  });

  it("recupera una copia física con la misma clave si la respuesta se pierde", async () => {
    const context = { session, scope, ticketId: "70", printId: "80" };
    const parent = {
      jobId: "original",
      businessId: "1",
      locationId: "3",
      originalJobId: null,
      state: "EXECUTION_FINISHED",
      source: {
        type: "KITCHEN_TICKET_PRINT",
        kitchenTicketId: "70",
        kitchenTicketPrintId: "80",
      },
    };
    let copies = 0;
    mocks.request.mockImplementation(async (path: string) => {
      if (path.startsWith("/print-jobs?")) return { data: { jobs: [parent] } };
      if (path === "/print-jobs/original") return { data: { job: parent } };
      if (path === "/print-jobs/original/reprints") {
        if (++copies === 1) throw new Error("Respuesta perdida");
        return {
          data: {
            job: {
              ...parent,
              jobId: "copy",
              originalJobId: "original",
              state: "QUEUED",
            },
          },
        };
      }
      throw new Error("Ruta inesperada: " + path);
    });
    await expect(
      requestKitchenCopy(context, "Prueba de copia"),
    ).rejects.toThrow("Respuesta perdida");
    const pending = readKitchenCopy(context);
    expect(pending).not.toBeNull();
    await requestKitchenCopy(context, "Este motivo no reemplaza al original");
    const posts = mocks.request.mock.calls.filter(
      (call) => call[2]?.method === "POST",
    );
    expect(posts).toHaveLength(2);
    expect(posts[0][2].body).toEqual(posts[1][2].body);
    expect(posts[0][2].body.idempotencyKey).toBe(pending?.idempotencyKey);
    expect(readKitchenCopy(context)).toBeNull();
  });

  it.each(["QUEUED", "OUTCOME_UNKNOWN"])(
    "no crea copias físicas de una comanda en %s",
    async (state) => {
      const context = { session, scope, ticketId: "70", printId: "80" };
      mocks.request.mockResolvedValue({
        data: {
          jobs: [
            {
              jobId: "original",
              businessId: "1",
              locationId: "3",
              originalJobId: null,
              state,
              source: {
                type: "KITCHEN_TICKET_PRINT",
                kitchenTicketId: "70",
                kitchenTicketPrintId: "80",
              },
            },
          ],
        },
      });
      await expect(
        requestKitchenCopy(context, "Prueba de copia"),
      ).rejects.toThrow("pendiente");
      expect(
        mocks.request.mock.calls.some((call) => call[2]?.method === "POST"),
      ).toBe(false);
    },
  );
});

it("opting out of a sale receipt survives recovery without settings, documents or print requests", async () => {
  await prepareSaleAutoPrint(session, "3", "50", undefined, false);
  expect(readSaleAutoPrint(session, "3", "50")?.state).toBe("SKIPPED");
  expect(mocks.settings).not.toHaveBeenCalled();
  await completeSaleAutoPrint(session, "3", "50", sale);
  await completeSaleAutoPrint(session, "3", "50");
  expect(mocks.request).not.toHaveBeenCalled();
  expect(mocks.trigger).not.toHaveBeenCalled();
  expect(readSaleAutoPrint(session, "3", "50")?.printReceipt).toBe(false);
  expect(readSaleAutoPrint(session, "3", "50")?.saleId).toBe("60");
  await prepareSaleAutoPrint(session, "3", "50", undefined, true);
  expect(readSaleAutoPrint(session, "3", "50")?.state).toBe("SKIPPED");
});
it("allows changing the receipt choice before posting, without replacing a recorded sale", async () => {
  await prepareSaleAutoPrint(session, "3", "50");
  await prepareSaleAutoPrint(session, "3", "50", undefined, false);
  expect(readSaleAutoPrint(session, "3", "50")?.printReceipt).toBe(false);
  await prepareSaleAutoPrint(session, "3", "50", undefined, true);
  expect(readSaleAutoPrint(session, "3", "50")?.state).toBe("WAITING_SALE");
  expect(readSaleAutoPrint(session, "3", "50")?.printReceipt).toBe(true);
  expect(readSaleAutoPrint(session, "3", "51")).toBeNull();
});
it("does not continue without saving the no-print decision", async () => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {
      throw new Error("storage denied");
    },
  });
  await expect(
    prepareSaleAutoPrint(session, "3", "50", undefined, false),
  ).rejects.toThrow("La venta no se envió");
  expect(mocks.trigger).not.toHaveBeenCalled();
});

it.each(["TABLE", "TAKEAWAY", "DELIVERY"])(
  "no-comanda for %s confirms but never requests settings, documents or printing, even on recovery",
  async () => {
    const {
      confirmWithInitialKitchenPrint,
      resumeInitialKitchenPrint,
      readInitialKitchenPrint,
    } =
      await import("../src/features/printing/services/kitchen-initial-print.service");
    mocks.confirm.mockResolvedValue({
      order,
      kitchenTickets: [{ id: "70", currentVersion: 1 }],
    });
    const result = await confirmWithInitialKitchenPrint(
      session,
      scope,
      "50",
      false,
    );
    expect(result.order).toBe(order);
    expect(mocks.confirm).toHaveBeenCalledOnce();
    expect(readInitialKitchenPrint(session, "3", "50")?.printKitchen).toBe(
      false,
    );
    expect(readInitialKitchenPrint(session, "3", "50")?.state).toBe("DONE");
    await resumeInitialKitchenPrint(session, scope, "50");
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.history).not.toHaveBeenCalled();
    expect(mocks.initial).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  },
);
it("public pickup and delivery confirmation honor the per-order no-comanda choice", async () => {
  const { setKitchenPrintChoice, readKitchenPrintChoice } =
    await import("../src/features/printing/services/kitchen-print-choice.service");
  for (const serviceType of ["TAKEAWAY", "DELIVERY"]) {
    setKitchenPrintChoice(session, "3", "50", false);
    mocks.getOrder
      .mockResolvedValueOnce({ ...order, serviceType, status: "OPEN" })
      .mockResolvedValue({ ...order, serviceType });
    await confirmPublicOrderWithPrint(session, scope, "50");
    expect(readKitchenPrintChoice(session, "3", "50")).toBe(true);
  }
  expect(mocks.confirm).toHaveBeenCalledTimes(2);
  expect(mocks.trigger).not.toHaveBeenCalled();
  expect(mocks.settings).not.toHaveBeenCalled();
});
it("saved additions without comanda remain skipped when recovered", async () => {
  const { addItemsWithKitchenPrint, readAdditionPrints, resumeAdditionPrint } =
    await import("../src/features/printing/services/kitchen-addition-print.service");
  mocks.addItems.mockResolvedValue([{ id: "90" }]);
  await addItemsWithKitchenPrint(
    session,
    scope,
    "50",
    [{ productId: "7", quantity: 1, notes: null }],
    false,
  );
  const saved = readAdditionPrints(session, scope, "50")[0];
  expect(saved.printKitchen).toBe(false);
  expect(saved.addedIds).toEqual(["90"]);
  await resumeAdditionPrint(session, scope, "50", saved.id);
  expect(mocks.addItems).toHaveBeenCalledOnce();
  expect(mocks.settings).not.toHaveBeenCalled();
  expect(mocks.history).not.toHaveBeenCalled();
  expect(mocks.trigger).not.toHaveBeenCalled();
});
it("a lost confirmation response retains its no-comanda decision", async () => {
  const {
    confirmWithInitialKitchenPrint,
    resumeInitialKitchenPrint,
    readInitialKitchenPrint,
  } =
    await import("../src/features/printing/services/kitchen-initial-print.service");
  mocks.confirm.mockRejectedValue(new Error("Lost response"));
  await expect(
    confirmWithInitialKitchenPrint(session, scope, "50", false),
  ).rejects.toThrow("Lost response");
  expect(readInitialKitchenPrint(session, "3", "50")?.printKitchen).toBe(false);
  await resumeInitialKitchenPrint(session, scope, "50");
  expect(mocks.confirm).toHaveBeenCalledOnce();
  expect(mocks.trigger).not.toHaveBeenCalled();
  expect(mocks.settings).not.toHaveBeenCalled();
});
it("cannot send a no-comanda confirmation if the decision cannot be journaled", async () => {
  const { confirmWithInitialKitchenPrint } =
    await import("../src/features/printing/services/kitchen-initial-print.service");
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {
      throw new Error("storage denied");
    },
  });
  await expect(
    confirmWithInitialKitchenPrint(session, scope, "50", false),
  ).rejects.toThrow("storage denied");
  expect(mocks.confirm).not.toHaveBeenCalled();
  expect(mocks.trigger).not.toHaveBeenCalled();
});
