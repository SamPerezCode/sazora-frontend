import type {
  PublicLocation,
  PublicMenu,
} from "../schemas/public-menu.schema";
import { publicContact } from "../utils/public-site";
import { MenuImage } from "./MenuImage";
import "../public-footer.css";

export function PublicFooter({
  menu,
  location,
  compact = false,
}: {
  menu: PublicMenu;
  location?: PublicLocation;
  compact?: boolean;
}) {
  const { business } = menu;
  const contact = publicContact(
    business,
    location ?? menu.locations[0]
  );
  return (
    <footer
      className={"pf-footer" + (compact ? " pf-footer--compact" : "")}
    >
      <div className="pf-inner">
        <div className="pf-grid">
          <div className="pf-brand-column">
            <div className="pf-brand">
              <MenuImage
                src={business.logoUrl}
                alt=""
                className="pf-logo"
              />
              <strong>{business.name}</strong>
            </div>
            {business.tagline && <p>{business.tagline}</p>}
          </div>
          <div className="pf-column">
            <h2>Contacto</h2>
            {location && <strong>{location.name}</strong>}
            {contact.address &&
              (contact.mapUrl ? (
                <a
                  href={contact.mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {contact.address}
                </a>
              ) : (
                <p>{contact.address}</p>
              ))}
            {contact.phone && (
              <a href={"tel:" + contact.phone.replace(/[^\d+]/g, "")}>
                {contact.phone}
              </a>
            )}
            {business.openingHoursText && (
              <p className="pf-hours">{business.openingHoursText}</p>
            )}
            {contact.whatsappUrl && (
              <a
                href={contact.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                WhatsApp
              </a>
            )}
            {contact.instagramUrl && (
              <a
                href={contact.instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                @{contact.instagram}
              </a>
            )}
          </div>
          <div className="pf-column">
            <h2>Puntos de venta</h2>
            {menu.locations.length ? (
              menu.locations.map((item) => {
                const info = publicContact(business, item);
                return (
                  <div key={item.id} className="pf-location">
                    <strong>{item.name}</strong>
                    {item.address &&
                      (info.mapUrl ? (
                        <a
                          href={info.mapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {item.address}
                        </a>
                      ) : (
                        <p>{item.address}</p>
                      ))}
                    {item.phone && (
                      <a
                        href={
                          "tel:" + item.phone.replace(/[^\d+]/g, "")
                        }
                      >
                        {item.phone}
                      </a>
                    )}
                  </div>
                );
              })
            ) : (
              <p>
                Consulta nuestras ubicaciones por los canales de
                contacto.
              </p>
            )}
          </div>
        </div>
        <div className="pf-bottom">
          © {new Date().getFullYear()} {business.name}. Todos los
          derechos reservados.
        </div>
      </div>
    </footer>
  );
}
