import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  MapPin,
  MessageCircle,
  Pause,
  Play,
  Search,
  ShoppingBag,
} from "lucide-react";
import type { PublicMenu } from "../schemas/public-menu.schema";
import { money } from "../../../lib/money";
import { resolveFileUrl } from "../../../lib/files";
import { themeFor } from "../utils/public-menu-theme";
import { normalize } from "../utils/public-menu.utils";
import { publicContact, publicPagePaths } from "../utils/public-site";
import { MenuImage } from "./MenuImage";
import { PublicFooter } from "./PublicFooter";

export function PublicSiteContent({
  menu,
  view,
  refreshing,
  loadError,
  onRefresh,
}: {
  menu: PublicMenu;
  view: "landing" | "catalog";
  refreshing: boolean;
  loadError: string;
  onRefresh: () => void;
}) {
  const { business } = menu;
  const paths = publicPagePaths(business.slug);
  const contact = publicContact(business, menu.locations[0]);
  const catalog = view === "catalog";
  useEffect(() => {
    const previous = document.title;
    document.title =
      (catalog ? "Nuestro menú | " : "") + business.name;
    window.scrollTo(0, 0);
    return () => {
      document.title = previous;
    };
  }, [business.name, catalog]);
  return (
    <div
      className={
        "pm-root ps-root" +
        (catalog ? " ps-root--catalog" : " ps-root--landing")
      }
      style={themeFor(business)}
    >
      <header className="ps-header">
        {catalog && (
          <Link to={paths.home} className="ps-back">
            <ArrowLeft size={16} aria-hidden />
            Volver al inicio
          </Link>
        )}
        <MenuImage
          src={business.logoUrl}
          alt=""
          className="ps-logo"
        />
        {!catalog && <span className="ps-eyebrow">Pan · Café</span>}
        <h1>
          {business.slug === "mokai-panaderia-cafe"
            ? "Le Mokai."
            : business.name}
        </h1>
        {!catalog && (
          <>
            <p className="ps-motto">
              Tu pausa favorita empieza aquí.
            </p>
            <p className="ps-intro">
              {business.tagline ||
                "Buen café, pan y momentos para compartir."}
            </p>
          </>
        )}
        {business.publicOrderingEnabled && (
          <Link to={paths.order} className="ps-order-link">
            <ShoppingBag size={17} aria-hidden />
            Hacer pedido
            <ArrowUpRight size={16} aria-hidden />
          </Link>
        )}
      </header>
      <main className="ps-main">
        <PublicHighlights menu={menu} />
        {loadError && (
          <div className="pm-notice" role="alert">
            <p>{loadError}</p>
            <button
              className="pm-secondary"
              disabled={refreshing}
              onClick={onRefresh}
            >
              Reintentar
            </button>
          </div>
        )}
        {catalog ? (
          <ReadingCatalog menu={menu} />
        ) : (
          <>
            <Link to={paths.catalog} className="ps-menu-link">
              <span className="ps-book">
                <BookOpen size={24} aria-hidden />
              </span>
              <span>
                <strong>Ver el menú</strong>
                <small>Encuentra tu próximo favorito</small>
              </span>
              <ArrowUpRight size={22} aria-hidden />
            </Link>
            <nav
              className="ps-contact-links"
              aria-label="Visítanos y contáctanos"
            >
              {contact.mapUrl && (
                <a
                  href={contact.mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MapPin size={22} aria-hidden />
                  <strong>Cómo llegar</strong>
                  <ArrowUpRight size={16} aria-hidden />
                </a>
              )}
              {contact.whatsappUrl && (
                <a
                  href={contact.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={22} aria-hidden />
                  <strong>WhatsApp</strong>
                  <ArrowUpRight size={16} aria-hidden />
                </a>
              )}
              {contact.instagramUrl && (
                <a
                  href={contact.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <rect x="3" y="3" width="18" height="18" rx="5" />
                    <circle cx="12" cy="12" r="4" />
                    <circle
                      cx="17.5"
                      cy="6.5"
                      r="1"
                      fill="currentColor"
                      stroke="none"
                    />
                  </svg>
                  <strong>Instagram</strong>
                  <ArrowUpRight size={16} aria-hidden />
                </a>
              )}
            </nav>
          </>
        )}
        <PublicFooter
          menu={menu}
          location={menu.locations[0]}
          compact
        />
      </main>
    </div>
  );
}

function PublicHighlights({ menu }: { menu: PublicMenu }) {
  const [failedImages, setFailedImages] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const products = menu.categories
    .flatMap((category) => category.products)
    .filter((product) => {
      const image = product.imageUrl?.trim();
      return (
        !!image && !!resolveFileUrl(image) && !failedImages.has(image)
      );
    });
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(
    () =>
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  const active = products[index % (products.length || 1)];
  useEffect(() => {
    if (!playing || products.length < 2) return;
    const timer = window.setInterval(() => {
      if (!document.hidden)
        setIndex((value) => (value + 1) % products.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [playing, products.length]);
  const move = (delta: number) =>
    setIndex(
      (value) => (value + delta + products.length) % products.length
    );
  if (!active) return null;
  return (
    <section
      className="ps-highlights"
      aria-label="Un antojo para cada momento"
      aria-roledescription="carrusel"
    >
      <MenuImage
        key={active.imageUrl}
        src={active.imageUrl!.trim()}
        alt={active.name}
        className="ps-hero-image"
        onError={() =>
          setFailedImages(
            (previous) =>
              new Set([...previous, active.imageUrl!.trim()])
          )
        }
      />
      <div className="ps-hero-shade" />
      <div className="ps-hero-caption">
        <p>Un antojo para cada momento</p>
        <h2>{active.name}</h2>
      </div>
      {products.length > 1 && (
        <div className="ps-slider-controls">
          <span aria-live={playing ? "off" : "polite"}>
            {(index % products.length) + 1} / {products.length}
          </span>
          <div>
            <button
              aria-label="Producto anterior"
              onClick={() => move(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              aria-label={
                playing
                  ? "Pausar presentación"
                  : "Reproducir presentación"
              }
              onClick={() => setPlaying((value) => !value)}
            >
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button
              aria-label="Producto siguiente"
              onClick={() => move(1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function ReadingCatalog({ menu }: { menu: PublicMenu }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(menu.categories[0]?.id ?? "");
  const searchId = useId();
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const categories = menu.categories
    .map((category) => ({
      ...category,
      products: category.products.filter((product) =>
        terms.every((term) =>
          normalize(
            [
              category.name,
              product.name,
              product.description ?? "",
            ].join(" ")
          ).includes(term)
        )
      ),
    }))
    .filter((category) => category.products.length);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (a, b) =>
              a.boundingClientRect.top - b.boundingClientRect.top
          )[0];
        if (visible)
          setActive(
            (visible.target as HTMLElement).dataset.readingCategory ??
              ""
          );
      },
      { rootMargin: "-160px 0px -55% 0px" }
    );
    document
      .querySelectorAll("[data-reading-category]")
      .forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [menu, query]);
  return (
    <div className="ps-catalog">
      <div className="ps-catalog-heading">
        <div>
          <h2>Conoce nuestro menú</h2>
          <p>
            {menu.business.publicOrderingEnabled
              ? "Si deseas hacer un pedido, pulsa «Hacer pedido»."
              : "Descubre nuestros productos."}
          </p>
        </div>
        <span>Carta de consulta</span>
      </div>
      <div className="ps-catalog-nav">
        <label className="ps-search" htmlFor={searchId}>
          <Search size={19} aria-hidden />
          <span className="sr-only">Buscar en la carta</span>
          <input
            id={searchId}
            type="search"
            placeholder="¿Qué se te antoja?"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {!!categories.length && (
          <nav
            className="ps-category-links"
            aria-label="Categorías de la carta"
          >
            {categories.map((category) => (
              <a
                key={category.id}
                href={"#carta-" + category.id}
                aria-current={
                  active === category.id ? "true" : undefined
                }
                onClick={() => setActive(category.id)}
              >
                {category.name}
              </a>
            ))}
          </nav>
        )}
      </div>
      {!categories.length && (
        <p className="pm-empty" role="status">
          {query
            ? "No encontramos productos con esa búsqueda."
            : "Pronto encontrarás aquí nuestra carta."}
        </p>
      )}
      {categories.map((category) => (
        <section
          className="ps-reading-category"
          id={"carta-" + category.id}
          key={category.id}
          data-reading-category={category.id}
        >
          <div className="ps-category-heading">
            <h2>{category.name}</h2>
            <small>
              {category.products.length}{" "}
              {category.products.length === 1 ? "opción" : "opciones"}
            </small>
          </div>
          {category.description && (
            <p className="ps-category-description">
              {category.description}
            </p>
          )}
          <div className="ps-reading-products">
            {category.products.map((product) => (
              <article
                className="ps-reading-product"
                key={product.id}
              >
                {product.imageUrl && (
                  <MenuImage
                    src={product.imageUrl}
                    alt={product.name}
                  />
                )}
                <div>
                  <h3>{product.name}</h3>
                  {product.description && (
                    <p>{product.description}</p>
                  )}
                  <strong>
                    {money(
                      product.currentPrice,
                      menu.business.currencyCode
                    )}
                  </strong>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
