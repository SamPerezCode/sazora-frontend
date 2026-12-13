import { buildWhatsAppUrl } from "../../../lib/whatsapp";
import type {
  PublicBusiness,
  PublicLocation,
} from "../schemas/public-menu.schema";
import { getInstagramHandle, normalize } from "./public-menu.utils";

export const LE_MOKAI_SLUG = "mokai-panaderia-cafe";

export function publicPagePaths(slug: string) {
  const home =
    slug === LE_MOKAI_SLUG
      ? "/le-mokai"
      : "/negocios/" + encodeURIComponent(slug);
  return {
    home,
    catalog: home + "/menu",
    order: "/menu/" + encodeURIComponent(slug),
  };
}

export function publicContact(
  business: PublicBusiness,
  location?: PublicLocation
) {
  const address =
    location?.address?.trim() || business.address?.trim() || null;
  const castellana =
    normalize(business.name).replace(/[^a-z0-9]/g, "") ===
      "lemokaipanycafe" &&
    normalize(location?.name ?? "").replace(/[^a-z0-9]/g, "") ===
      "lemokailacastellana";
  const mapUrl = castellana
    ? "https://maps.app.goo.gl/f1d2S3F93GJuaLqNA?g_st=aw"
    : address
      ? "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(address)
      : null;
  const instagram = getInstagramHandle(business.instagram);
  return {
    address,
    mapUrl,
    phone: location?.phone || business.phone,
    whatsappUrl: buildWhatsAppUrl(
      business.phone,
      "Hola, quisiera información sobre " + business.name + "."
    ),
    instagram,
    instagramUrl: instagram
      ? "https://www.instagram.com/" + encodeURIComponent(instagram)
      : null,
  };
}
