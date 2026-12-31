

export function normalizeWhatsAppPhone(
  phone: string | null | undefined
): string | null {
  const value = phone?.trim();

  if (!value || !/^\+?[\d\s().-]+$/.test(value)) {
    return null;
  }

  const international =
    value.startsWith("+") || value.startsWith("00");

  let digits = value.replace(/\D/g, "");

  if (value.startsWith("00")) {
    digits = digits.slice(2);
  }

  // Los números nacionales admitidos aquí corresponden a Colombia.
  if (!international && digits.length === 10) {
    if (!/^(?:3\d{9}|60[1-8]\d{7})$/.test(digits)) {
      return null;
    }

    digits = "57" + digits;
  }

  return /^[1-9]\d{9,14}$/.test(digits) ? digits : null;
}

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  message: string
): string | null {
  const number = normalizeWhatsAppPhone(phone);

  if (!number) return null;

  // Use the official send endpoint directly, without the wa.me redirect.
  // The message stays plain text until URLSearchParams encodes it once.
  const url = new URL("https://api.whatsapp.com/send");
  url.searchParams.set("phone", number);
  url.searchParams.set("text", message);
  return url.toString();
}

/** Open the native Android handler from the original user gesture.
 * Keep the standard HTTPS link as Chrome's fallback and on other platforms.
 * Do not decode user text manually: literal percent signs must survive too.
 */
export function whatsAppLinkProps(
  url: string,
  userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent
): { href: string; target?: "_blank"; rel?: string } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { href: url };
  }
  if (
    parsed.origin !== "https://api.whatsapp.com" ||
    !/^\/send\/?$/.test(parsed.pathname)
  ) return { href: url };

  const phone = parsed.searchParams.get("phone");
  const message = parsed.searchParams.get("text");
  if (!phone || !/^[1-9]\d{9,14}$/.test(phone) || message === null) {
    return { href: url };
  }

  if (/Android/i.test(userAgent)) {
    // A VIEW intent bypasses HTTPS app-link interception and the intermediate
    // web page. No package is forced, so WhatsApp Business can handle it too.
    const nativeQuery = "phone=" + phone + "&text=" + encodeURIComponent(message);
    return {
      href: "intent://send?" + nativeQuery +
        "#Intent;scheme=whatsapp;S.browser_fallback_url=" +
        encodeURIComponent(url) + ";end",
    };
  }
  return { href: url, target: "_blank", rel: "noopener noreferrer" };
}
