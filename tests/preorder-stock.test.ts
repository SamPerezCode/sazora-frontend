import { describe, expect, it } from "vitest";
import { preorderStockIssue } from "../src/features/sales/utils/preorder-stock";

const product = {
  productId: "1", productName: "Agua F11", isAvailable: true,
  isInventoryTracked: true, maxOrderQuantity: 3,
};

describe("existencias de pedidos manuales", () => {
  it("bloquea el producto agotado aunque exista en el catálogo", () => {
    expect(preorderStockIssue([{ ...product, isAvailable: false, maxOrderQuantity: 0 }], new Map([["1", 1]]))).toContain("no está disponible");
  });
  it("considera la cantidad ya guardada junto con la nueva adición", () => {
    const saved = 2;
    const added = 2;
    expect(preorderStockIssue([product], new Map([["1", saved + added]]))).toContain("máximo disponible 3");
  });
  it("permite una cantidad que coincide con las existencias disponibles", () => {
    expect(preorderStockIssue([product], new Map([["1", 3]]))).toBe("");
  });
  it("bloquea productos sin disponibilidad verificada", () => {
    expect(preorderStockIssue([], new Map([["1", 1]]))).toContain("No se pudo verificar");
    expect(preorderStockIssue([{ ...product, maxOrderQuantity: null }], new Map([["1", 1]]))).toContain("no se pudo verificar");
  });
  it("permite productos disponibles sin control de inventario", () => {
    expect(preorderStockIssue([{ ...product, isInventoryTracked: false, maxOrderQuantity: null }], new Map([["1", 20]]))).toBe("");
  });
});
