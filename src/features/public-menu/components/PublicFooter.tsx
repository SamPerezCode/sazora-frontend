import type {
  PublicLocation,
  PublicMenu,
} from "../schemas/public-menu.schema";
import { publicContact } from "../utils/public-site";
import { ClosedBadge } from "./ClosedBadge";
import { WhatsAppIcon } from "./WhatsAppIcon";
import { InstagramIcon } from "./InstagramIcon";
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
          <div className="pf-column">
            <h2>Contacto</h2>
            <div className="pf-contact-details">
              <div className="pf-contact-address">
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
                  <a
                    className="pf-channel-link"
                    href={
                      contact.whatsappUrl ??
                      "tel:" + contact.phone.replace(/[^\d+]/g, "")
                    }
                    target={
                      contact.whatsappUrl ? "_blank" : undefined
                    }
                    rel={
                      contact.whatsappUrl
                        ? "noopener noreferrer"
                        : undefined
                    }
                    aria-label={
                      contact.whatsappUrl
                        ? `WhatsApp: ${contact.phone}`
                        : `Llamar al ${contact.phone}`
                    }
                  >
                    {contact.whatsappUrl && <WhatsAppIcon />}
                    <span>{contact.phone}</span>
                  </a>
                )}
              </div>
              <div className="pf-contact-channels">
                {business.openingHoursText && (
                  <p className="pf-hours">
                    {business.openingHoursText}
                  </p>
                )}
                <ClosedBadge business={business} />
                <div className="pf-social-links">
                  {contact.instagramUrl && (
                    <a
                      className="pf-channel-link"
                      href={contact.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <InstagramIcon />
                      <span>@{contact.instagram}</span>
                    </a>
                  )}
                </div>
              </div>
            </div>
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
