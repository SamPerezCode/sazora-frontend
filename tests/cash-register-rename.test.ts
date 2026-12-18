
import { beforeEach, expect, it, vi } from "vitest";
import { reportSession } from "./fixtures/product-sales-report";
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/lib/http/client", () => ({ request: mocks.request }));
import { renameRegister } from "../src/features/cash/services/cash.service";
import { renameRegisterInput } from "../src/features/cash/schemas/cash.schema";
const register = { id: "1", businessId: "1", locationId: "2", code: "MAIN", name: "Caja principal", isActive: true, location: {id: "2", code: "CENTRO", name: "Centro", isSalesLocation: true, isActive: true} };
beforeEach(() => { mocks.request.mockReset(); });
it("updates only the existing register name with one PATCH and the current user session", async () => {
  mocks.request.mockResolvedValue({ status: "success", data: { cashRegister: register } });
  const signal = new AbortController().signal;
  const result = await renameRegister("1", {name: "  Caja principal  "}, reportSession, signal);
  expect(mocks.request).toHaveBeenCalledTimes(1);
  expect(mocks.request.mock.calls[0][0]).toBe("/cash-registers/1");
  expect(mocks.request.mock.calls[0][2]).toMatchObject({ method: "PATCH", body: {name: "Caja principal"}, accessToken: reportSession.accessToken, signal });
  expect(result.id).toBe("1");
});
it("rejects a different business or register in the response", async () => {
  mocks.request.mockResolvedValueOnce({data: {cashRegister: {...register, businessId: "2"}}});
  await expect(renameRegister("1", {name: "Name"}, reportSession, new AbortController().signal)).rejects.toThrow("negocio");
  mocks.request.mockResolvedValueOnce({data: {cashRegister: {...register, id: "9"}}});
  await expect(renameRegister("1", {name: "Name"}, reportSession, new AbortController().signal)).rejects.toThrow("caja seleccionada");
});
it("validates the name and prevents editing code or location through this operation", () => {
  for (const input of [{name: " "}, {name: "x".repeat(121)}, {name: "Valid", code: "CHANGE"}, {name: "Valid", locationId: "3"}]) expect(renameRegisterInput.safeParse(input).success).toBe(false);
});
