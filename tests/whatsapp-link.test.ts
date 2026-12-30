import { describe, expect, it } from "vitest";
import { buildWhatsAppUrl } from "../src/lib/whatsapp";

describe("WhatsApp links", () => {
  it.each([
    "Hola, me gustaría recibir más información sobre los productos de Le Mokaï Pan y Café.",
    "Pedido #25\n2 × café & pan\nTotal: $12.500 + envío",
    "Descuento 20% y texto literal %20 / %C3%A9",
    "Hola 👋 ¿Tienen quesillo?",
  ])("preserves the exact readable message: %s", (message) => {
    const url = new URL(buildWhatsAppUrl("+57 300 601 8709", message)!);
    expect(url.origin).toBe("https://api.whatsapp.com");
    expect(url.pathname).toBe("/send");
    expect(url.searchParams.get("phone")).toBe("573006018709");
    expect(url.searchParams.get("text")).toBe(message);
    expect([...url.searchParams.keys()]).toEqual(["phone", "text"]);
  });

  it("does not pre-encode accents or spaces inside the message", () => {
    const link = buildWhatsAppUrl("3006018709", "Hola, café Mokaï")!;
    expect(link).not.toContain("%2520");
    expect(link).not.toContain("%25C3");
    expect(new URL(link).searchParams.get("text")).toBe("Hola, café Mokaï");
  });

  it.each([null, undefined, "", "javascript:alert(1)", "123", "3006018709?text=otro"])(
    "rejects invalid phone %s", (phone) => {
      expect(buildWhatsAppUrl(phone, "Hola")).toBeNull();
    }
  );
});
