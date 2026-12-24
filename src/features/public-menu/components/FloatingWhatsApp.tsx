import { MessageCircle } from "lucide-react";
import "../floating-whatsapp.css";

export function FloatingWhatsApp({ url }: { url: string }) {
  return (
    <a
      className="pm-floating-whatsapp"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Consultar productos por WhatsApp"
      title="Escríbenos por WhatsApp"
    >
      <MessageCircle size={28} aria-hidden="true" />
      <span>WhatsApp</span>
    </a>
  );
}
