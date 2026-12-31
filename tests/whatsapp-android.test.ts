import { describe, expect, it } from "vitest";
import { buildWhatsAppUrl, whatsAppLinkProps } from "../src/lib/whatsapp";

const android = "Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/143 Mobile";
describe("Native Android WhatsApp handoff", () => {
  it.each([
    "Hola, me gustaría recibir más información sobre los productos de Le Mokaï Pan y Café.",
    "Pedido #25\n2 × café & pan + envío\n20% / texto literal %20 👋",
    "Mensaje;S.browser_fallback_url=https://example.com;end #Intent;",
  ])("carries the original text and an independent HTTPS fallback: %s", (message) => {
    const web=buildWhatsAppUrl("3006018709",message)!;
    const props=whatsAppLinkProps(web,android);
    expect(props.target).toBeUndefined();
    expect(props.href).toMatch(/^intent:\/\/send\?phone=573006018709&text=/);
    const [native,extras]=props.href.split("#Intent;");
    const nativeUrl=new URL(native.replace("intent:","whatsapp:"));
    expect(nativeUrl.searchParams.get("text")).toBe(message);
    expect(nativeUrl.searchParams.get("phone")).toBe("573006018709");
    expect(native).not.toContain("+me+");
    expect(extras).toMatch(/^scheme=whatsapp;S.browser_fallback_url=/);
    expect(extras).not.toContain("package=");
    const fallback=decodeURIComponent(extras.slice("scheme=whatsapp;S.browser_fallback_url=".length,-4));
    expect(fallback).toBe(web);
    expect(new URL(fallback).searchParams.get("text")).toBe(message);
  });
  it.each(["", "Mozilla/5.0 (Windows NT 10.0)","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)"])(
    "retains HTTPS on other platforms: %s", (ua) => {
      const web=buildWhatsAppUrl("3006018709","Hola, café")!;
      expect(whatsAppLinkProps(web,ua)).toEqual({href:web,target:"_blank",rel:"noopener noreferrer"});
    }
  );
  it.each(["tel:+573006018709","https://example.com/send?phone=573006018709&text=Hola","https://api.whatsapp.com/send?phone=invalid&text=Hola","https://api.whatsapp.com/other?phone=573006018709&text=Hola"])(
    "does not convert unrelated or invalid links: %s", (url) => {
      expect(whatsAppLinkProps(url,android)).toEqual({href:url});
    }
  );
});
