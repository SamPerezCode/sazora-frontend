import { useEffect, useRef, useState } from "react";
import { Maximize } from "lucide-react";
import { getPublicMenu } from "../services/public-menu.service";
import type { PublicMenu } from "../schemas/public-menu.schema";
import { LE_MOKAI_SLUG } from "../utils/public-site";
import { tvMenuSlides } from "../utils/tv-menu";
import { resolveFileUrl } from "../../../lib/files";
import { money } from "../../../lib/money";
import "../public-tv.css";

const ROTATION_MS = 14000;
const REFRESH_MS = 60000;

export function PublicTvPage() {
  const [menu, setMenu] = useState<PublicMenu | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [fullscreenError, setFullscreenError] = useState("");
  const screen = useRef<HTMLElement>(null);

  useEffect(() => {
    const previous = document.title;
    document.documentElement.classList.add("mokai-tv-document");
    document.title = "Le Mokaï · Menú del salón";
    let stopped = false;
    let timeout: ReturnType<typeof setTimeout>;
    let request: AbortController;
    async function refresh() {
      request = new AbortController();
      const deadline = setTimeout(() => request.abort(), 20000);
      try {
        const next = await getPublicMenu(
          LE_MOKAI_SLUG,
          request.signal
        );
        if (!stopped) {
          setMenu(next);
          setFailed(false);
        }
      } catch {
        if (!stopped) setFailed(true);
      } finally {
        clearTimeout(deadline);
        if (!stopped) timeout = setTimeout(refresh, REFRESH_MS);
      }
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timeout);
      request?.abort();
      document.title = previous;
      document.documentElement.classList.remove("mokai-tv-document");
    };
  }, []);

  const slides = menu ? tvMenuSlides(menu) : [];
  const count = slides.length;
  useEffect(() => {
    if (count < 1) return;
    const timer = setInterval(
      () => setIndex((previous) => previous + 1),
      ROTATION_MS
    );
    return () => clearInterval(timer);
  }, [count]);
  const slide = slides[index % count];
  const featured = slide?.products[0];
  const companions = slide?.products.slice(1) ?? [];
  async function fullscreen() {
    try {
      if (!screen.current?.requestFullscreen) throw new Error();
      await screen.current.requestFullscreen();
      setFullscreenError("");
    } catch {
      setFullscreenError(
        "Activa pantalla completa desde el navegador del televisor."
      );
    }
  }
  return (
    <main ref={screen} className="mokai-tv">
      <div className="mokai-tv-controls">
        <button onClick={fullscreen}>
          <Maximize size={20} aria-hidden="true" />
          Pantalla completa
        </button>
        {fullscreenError && <p role="status">{fullscreenError}</p>}
      </div>
      <header className="mokai-tv-header">
        <div className="mokai-tv-logo">
          <img
            src="/brand/mokai-horizontal-original.png"
            alt="Mokaï · Pan y café"
          />
        </div>
        <p>
          EL BUEN PAN. EL BUEN CAFÉ.
          <span>Tu pausa favorita empieza aquí.</span>
        </p>
        <div className="mokai-tv-menu-label">
          NUESTRA CARTA<span>Hecho para disfrutar</span>
        </div>
      </header>
      {featured && menu && slide ? (
        <div key={slide.id} className="mokai-tv-content">
          <section className="mokai-tv-feature">
            <div className="mokai-tv-feature-image">
              <TvImage src={featured.imageUrl} alt={featured.name} />
            </div>
            <div className="mokai-tv-feature-info">
              <span className="mokai-tv-eyebrow">
                UN ANTOJO PARA CADA MOMENTO
              </span>
              <h1>{featured.name}</h1>
              <strong>
                {money(
                  featured.currentPrice,
                  menu.business.currencyCode
                )}
              </strong>
            </div>
          </section>
          <section
            className="mokai-tv-list"
            aria-label={slide.category}
          >
            <div className="mokai-tv-category">
              <span className="mokai-tv-eyebrow">
                EXPLORA NUESTRO MENÚ
              </span>
              <h2>{slide.category}</h2>
              <div className="mokai-tv-category-line" />
            </div>
            {companions.length ? (
              <div className="mokai-tv-products">
                {companions.map((product) => (
                  <article
                    key={product.id}
                    className="mokai-tv-product"
                  >
                    <div className="mokai-tv-thumbnail">
                      <TvImage src={product.imageUrl} alt="" />
                    </div>
                    <h3>{product.name}</h3>
                    <strong>
                      {money(
                        product.currentPrice,
                        menu.business.currencyCode
                      )}
                    </strong>
                  </article>
                ))}
              </div>
            ) : (
              <div className="mokai-tv-story">
                <span aria-hidden="true">✦</span>
                <p>
                  Tu próximo favorito
                  <br />
                  está aquí.
                </p>
                <p>Pan, café y buenos momentos.</p>
              </div>
            )}
            <p className="mokai-tv-invitation">
              Elige tu favorito. Nosotros lo preparamos.
            </p>
          </section>
        </div>
      ) : (
        <section className="mokai-tv-empty">
          <h1>
            {!menu
              ? failed
                ? "Estamos reconectando con nuestra carta."
                : "Estamos preparando nuestra carta."
              : "Pronto encontrarás aquí nuestros favoritos."}
          </h1>
          <p>
            Hacer que el buen pan y el buen café vuelvan a importar.
          </p>
        </section>
      )}
      <footer className="mokai-tv-footer">
        <span>ARTESANAL POR NATURALEZA.</span>
        <p>
          {failed
            ? "Conexión interrumpida · precios pendientes de actualizar"
            : "Hacer que el buen pan y el buen café vuelvan a importar."}
        </p>
        <span>
          {count ? `${(index % count) + 1} / ${count}` : "LE MOKAÏ"}
        </span>
      </footer>
      {count > 1 && (
        <div
          key={index}
          className="mokai-tv-progress"
          aria-hidden="true"
        >
          <span style={{ animationDuration: `${ROTATION_MS}ms` }} />
        </div>
      )}
    </main>
  );
}

function TvImage({ src, alt }: { src: string | null; alt: string }) {
  const url = resolveFileUrl(src);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return url && url !== failedUrl ? (
    <img src={url} alt={alt} onError={() => setFailedUrl(url)} />
  ) : (
    <div className="mokai-tv-image-placeholder">
      <img
        src="/brand/le-mokai-isotipo-v1.png"
        alt={alt ? `Le Mokaï · ${alt}` : ""}
      />
    </div>
  );
}
