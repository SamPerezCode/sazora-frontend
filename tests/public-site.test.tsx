// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PublicMenu } from "../src/features/public-menu/schemas/public-menu.schema";
import { PublicSiteContent } from "../src/features/public-menu/components/PublicSiteContent";
import { MenuContent } from "../src/features/public-menu/components/MenuContent";
import { PublicSitePage } from "../src/features/public-menu/pages/PublicSitePage";
import {
  publicContact,
  publicPagePaths,
  LE_MOKAI_SLUG,
} from "../src/features/public-menu/utils/public-site";

const mocks = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn() }));
vi.mock(
  "../src/features/public-menu/services/public-menu.service",
  () => ({ getPublicMenu: mocks.get, sendPublicOrder: mocks.send })
);
const sample: PublicMenu = {
  business: {
    name: "Le Mokai Pan y Cafe",
    slug: LE_MOKAI_SLUG,
    timezone: "America/Bogota",
    currencyCode: "COP",
    tagline: "Nuestro café y pan",
    phone: "3006018709",
    address: "Dirección del negocio",
    openingHoursText: "7:00 a. m. - 10:00 p. m.",
    instagram: "@lemokai",
    logoUrl: null,
    primaryColor: "#2e473b",
    accentColor: "#c79d77",
    publicMenuDescription: null,
    publicOrderingEnabled: true,
  },
  locations: [
    {
      id: "1",
      code: "POS-CENTRO",
      name: "Le Mokai La Castellana",
      address: "Dirección de la sede",
      phone: "3001234567",
    },
  ],
  categories: [
    {
      id: "1",
      name: "Bebidas",
      description: "Café de origen",
      imageUrl: null,
      displayOrder: 1,
      products: [
        {
          id: "1",
          name: "Café de origen",
          description: "Notas de panela",
          imageUrl: "https://images.example/cafe.jpg",
          currentPrice: "9000",
          isOrderable: true,
          availableLocationIds: ["1"],
        },
        {
          id: "2",
          name: "Agua",
          description: null,
          imageUrl: "https://images.example/agua.jpg",
          currentPrice: "2160",
          isOrderable: false,
          availableLocationIds: [],
        },
      ],
    },
    {
      id: "2",
      name: "Panadería",
      description: null,
      imageUrl: null,
      displayOrder: 2,
      products: [
        {
          id: "3",
          name: "Pan",
          description: null,
          imageUrl: null,
          currentPrice: "4500",
          isOrderable: true,
          availableLocationIds: ["1"],
        },
      ],
    },
  ],
};
let container: HTMLDivElement;
let root: Root;
let menu: PublicMenu;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  menu = structuredClone(sample);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mocks.get.mockReset().mockResolvedValue(menu);
  mocks.send.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
async function render(view: "landing" | "catalog") {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <PublicSiteContent
          menu={menu}
          view={view}
          refreshing={false}
          loadError=""
          onRefresh={() => {}}
        />
      </MemoryRouter>
    )
  );
}
describe("Páginas públicas", () => {
  it("recibe una ampliación del horario sin recargar la página", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T03:30:00Z"));
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    await act(async () =>
      root.render(
        <MemoryRouter>
          <PublicSitePage view="landing" slug={LE_MOKAI_SLUG} />
        </MemoryRouter>
      )
    );
    expect(
      container.querySelector("header .pm-closed-badge")?.textContent
    ).toBe("Cerrado");
    const extended = structuredClone(menu);
    extended.business.openingHoursText = "7:00 a. m. - 11:00 p. m.";
    mocks.get.mockResolvedValue(extended);
    await act(async () => {
      vi.advanceTimersByTime(60000);
    });
    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(container.querySelector(".pm-closed-badge")).toBeNull();
    expect(container.querySelector(".pf-hours")?.textContent).toBe(
      "7:00 a. m. - 11:00 p. m."
    );
  });
  it("rota fotos válidas automáticamente y se detiene cuando la página está oculta", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const hidden = vi
      .spyOn(document, "hidden", "get")
      .mockReturnValue(false);
    menu.categories[0].products = [
      ...Array.from({ length: 9 }, (_, index) => ({
        ...sample.categories[0].products[0],
        id: String(index + 10),
        name: "Foto " + (index + 1),
        imageUrl: `https://images.example/${index}.jpg`,
      })),
      {
        ...sample.categories[0].products[0],
        id: "90",
        name: "Sin foto",
        imageUrl: "   ",
      },
      {
        ...sample.categories[0].products[0],
        id: "91",
        name: "Foto inválida",
        imageUrl: "javascript:alert(1)",
      },
    ];
    await render("landing");
    expect(container.querySelector(".ps-slider-controls")).toBeNull();
    expect(
      container.querySelector(".ps-hero-caption h2")?.textContent
    ).toBe("Foto 1");
    await act(async () => {
      vi.advanceTimersByTime(6000);
    });
    expect(
      container.querySelector(".ps-hero-caption h2")?.textContent
    ).toBe("Foto 2");
    hidden.mockReturnValue(true);
    await act(async () => {
      vi.advanceTimersByTime(12000);
    });
    expect(
      container.querySelector(".ps-hero-caption h2")?.textContent
    ).toBe("Foto 2");
    await act(async () => {
      container
        .querySelector(".ps-hero-image img")!
        .dispatchEvent(new Event("error"));
    });
    expect(
      container.querySelector(".ps-hero-caption h2")?.textContent
    ).not.toBe("Foto 2");
  });
  it("oculta el carrusel cuando no hay productos con imagen", async () => {
    menu.categories.forEach((category) =>
      category.products.forEach((product) => {
        product.imageUrl = null;
      })
    );
    await render("catalog");
    expect(container.querySelector(".ps-highlights")).toBeNull();
    expect(
      container.querySelectorAll(".ps-reading-product")
    ).toHaveLength(3);
  });
  it("el menú de pedidos no muestra Volver a la carta", async () => {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <MenuContent
            menu={menu}
            refreshing={false}
            loadError=""
            onRefresh={() => {}}
          />
        </MemoryRouter>
      )
    );
    expect(container.textContent).not.toContain("Volver a la carta");
    expect(container.textContent).toContain("Mi pedido");
    const floating = container.querySelector<HTMLAnchorElement>(
      ".pm-floating-whatsapp"
    );
    expect(floating?.getAttribute("target")).toBe("_blank");
    expect(floating?.getAttribute("rel")).toContain("noopener");
    const whatsapp = new URL(floating!.href);
    expect(whatsapp.origin).toBe("https://api.whatsapp.com");
    expect(whatsapp.pathname).toBe("/send");
    expect(whatsapp.searchParams.get("phone")).toBe("573006018709");
    expect(whatsapp.searchParams.get("text")).toBe(
      "Hola, me gustaría recibir más información sobre los productos de Le Mokaï Pan y Café."
    );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(".pm-image-button")!
        .click()
    );
    expect(
      container.querySelector(".pm-floating-whatsapp")
    ).toBeNull();
  });
  it("mantiene los enlaces de pedidos existentes y genera rutas para otros negocios", () => {
    expect(publicPagePaths(LE_MOKAI_SLUG)).toEqual({
      home: "/le-mokai",
      catalog: "/carta",
      order: "/",
    });
    expect(publicPagePaths("otro-cafe").catalog).toBe(
      "/negocios/otro-cafe/menu"
    );
  });
  it("reutiliza el mapa existente y el WhatsApp del negocio usado por pedidos", () => {
    const contact = publicContact(menu.business, menu.locations[0]);
    expect(contact.mapUrl).toContain(
      "maps.app.goo.gl/f1d2S3F93GJuaLqNA"
    );
    expect(new URL(contact.whatsappUrl!).searchParams.get("phone")).toBe("573006018709");
    expect(
      new URL(contact.whatsappUrl!).searchParams.get("text")
    ).toBe(
      "Hola, me gustaría recibir más información sobre los productos de Le Mokaï Pan y Café."
    );
    expect(contact.phone).toBe("3006018709");
  });
  it("presenta la bienvenida, carta, pedido y contactos reales con un solo footer", async () => {
    await render("landing");
    expect(
      container.querySelector('a[href="/carta"]')?.textContent
    ).toContain("Ver el menú");
    expect(
      container.querySelector('a[href="/"]')?.textContent
    ).toContain("Hacer pedido");
    expect(
      container.querySelector(
        'nav a[href^="https://api.whatsapp.com/send?phone=573006018709"]'
      )
    ).not.toBeNull();
    expect(container.querySelectorAll("footer")).toHaveLength(1);
    expect(
      container.querySelector(
        'footer a[href^="https://api.whatsapp.com/send?phone=573006018709"]'
      )?.textContent
    ).toBe("3006018709");
    expect(
      container.querySelectorAll('footer a[href^="https://api.whatsapp.com/send?"]')
    ).toHaveLength(1);
    expect(
      container.querySelector('footer a[href^="https://api.whatsapp.com/send?"] svg')
    ).not.toBeNull();
    expect(
      container.querySelector(
        'footer a[href^="https://www.instagram.com/"] svg'
      )
    ).not.toBeNull();
    expect(
      container.querySelector('footer a[href="tel:3001234567"]')
    ).toBeNull();
    expect(container.textContent).toContain("Dirección de la sede");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("permite recorrer las fotos sin navegar ni enviar pedidos", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    await render("landing");
    const title = () =>
      container.querySelector(".ps-hero-caption h2")?.textContent;
    expect(title()).toBe("Café de origen");
    await act(async () => {
      vi.advanceTimersByTime(6000);
    });
    expect(title()).toBe("Agua");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("la carta es solo de consulta y busca sin importar tildes", async () => {
    await render("catalog");
    expect(
      container.querySelectorAll(".ps-reading-product")
    ).toHaveLength(3);
    expect(
      container.querySelector('[aria-label="Categorías de la carta"]')
    ).not.toBeNull();
    expect(container.textContent).not.toContain("Agregar");
    const input = container.querySelector(
      'input[type="search"]'
    ) as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, "cafe panela");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(
      container.querySelectorAll(".ps-reading-product")
    ).toHaveLength(1);
    expect(
      container.querySelector(".ps-reading-product")?.textContent
    ).toContain("Café de origen");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each(["landing", "catalog"] as const)(
    "mantiene el acceso al menú en %s sin inventar enlaces sin contacto",
    async (view) => {
      menu.business.publicOrderingEnabled = false;
      menu.business.phone = null;
      menu.business.instagram = null;
      menu.business.address = null;
      menu.locations = [];
      await render(view);
      expect(
        container
          .querySelector(".ps-order-link")
          ?.getAttribute("href")
      ).toBe("/");
      expect(
        container.querySelectorAll(".ps-contact-links a")
      ).toHaveLength(0);
      expect(container.textContent).not.toContain("undefined");
    }
  );
  it("carga los datos reales para la ruta de bienvenida sin depender de una sesión", async () => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/le-mokai"]}>
          <Routes>
            <Route
              path="/le-mokai"
              element={
                <PublicSitePage view="landing" slug={LE_MOKAI_SLUG} />
              }
            />
          </Routes>
        </MemoryRouter>
      )
    );
    expect(mocks.get).toHaveBeenCalledWith(
      LE_MOKAI_SLUG,
      expect.any(AbortSignal)
    );
    expect(container.querySelector(".ps-main")).not.toBeNull();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("WhatsApp public contact on Android", () => {
  function checkAndroidContactLinks(expected: number) {
    const links=container.querySelectorAll<HTMLAnchorElement>('a[href^="intent://send?"]');
    expect(links).toHaveLength(expected);
    expect(container.querySelectorAll('a[href^="https://api.whatsapp.com/send"]')).toHaveLength(0);
    for(const link of links) {
      expect(link.getAttribute("target")).toBeNull();
      const native=link.getAttribute("href")!.split("#Intent;")[0];
      const url=new URL(native.replace("intent:","whatsapp:"));
      expect(url.searchParams.get("phone")).toBe("573006018709");
      expect(url.searchParams.get("text")).toBe(
        "Hola, me gustaría recibir más información sobre los productos de Le Mokaï Pan y Café."
      );
    }
  }
  beforeEach(()=>vi.spyOn(navigator,"userAgent","get").mockReturnValue("Mozilla/5.0 (Linux; Android 14) Chrome/143 Mobile"));
  it.each(["landing","catalog"] as const)("uses native links in %s and its footer",async(view)=>{
    await render(view);
    checkAndroidContactLinks(view==="landing"?2:1);
  });
  it("uses native links in the order menu floating button and footer",async()=>{
    await act(async()=>root.render(
      <MemoryRouter>
        <MenuContent menu={menu} refreshing={false} loadError="" onRefresh={()=>{}} />
      </MemoryRouter>
    ));
    checkAndroidContactLinks(2);
    expect(container.querySelector('.pm-floating-whatsapp')?.getAttribute('href')).toMatch(/^intent:/);
  });
});
