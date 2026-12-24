// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { AppRouter } from "../src/app/router/AppRouter";

const auth = vi.hoisted(() => ({ state: { status: "guest" } }));
vi.mock("../src/features/auth/hooks/useAuth", () => ({
  useAuth: () => ({ state: auth.state }),
}));
vi.mock("../src/features/auth/pages/LoginPage", () => ({
  LoginPage: () => <h1>Acceso Sazora</h1>,
}));
vi.mock("../src/features/public-menu/pages/PublicSitePage", () => ({
  PublicSitePage: ({
    view,
    slug,
  }: {
    view: string;
    slug: string;
  }) => (
    <h1>
      {view} {slug}
    </h1>
  ),
}));
vi.mock("../src/features/public-menu/pages/PublicMenuPage", () => ({
  PublicMenuPage: ({ slug }: { slug?: string }) => (
    <h1>Pedido {slug ?? "enlace anterior"}</h1>
  ),
}));
vi.mock(
  "../src/features/public-menu/pages/PublicOrderTrackingPage",
  () => ({
    PublicOrderTrackingPage: () => <h1>Seguimiento público</h1>,
  })
);

let root: Root;
let container: HTMLDivElement;
function Address() {
  const location = useLocation();
  return (
    <output>
      {location.pathname}
      {location.search}
      {location.hash}
    </output>
  );
}
async function render(path: string) {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <AppRouter />
        <Address />
      </MemoryRouter>
    )
  );
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  auth.state = { status: "guest" };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("public home and administration entry", () => {
  it.each(["guest", "checking", "authenticated"])(
    "shows the public home independently of auth state %s",
    async (status) => {
      auth.state = { status };
      await render("/");
      expect(container.querySelector("h1")?.textContent).toBe(
        "Pedido mokai-panaderia-cafe"
      );
      expect(container.querySelector("output")?.textContent).toBe(
        "/"
      );
    }
  );
  it("opens the admin login and sends protected guest visits there", async () => {
    await render("/ventas");
    expect(container.querySelector("h1")?.textContent).toBe(
      "Acceso Sazora"
    );
    expect(container.querySelector("output")?.textContent).toBe(
      "/admin/login"
    );
  });
  it("preserves query and anchor when redirecting old login links", async () => {
    await render("/login?origen=guardado#formulario");
    expect(container.querySelector("output")?.textContent).toBe(
      "/admin/login?origen=guardado#formulario"
    );
  });
  it("preserves public links and category anchors", async () => {
    await render("/le-mokai/menu?categoria=5#pm-category-5");
    expect(container.querySelector("output")?.textContent).toBe(
      "/carta?categoria=5#pm-category-5"
    );
    expect(container.querySelector("h1")?.textContent).toBe(
      "catalog mokai-panaderia-cafe"
    );
  });
  it("opens the short ordering URL", async () => {
    await render("/menu");
    expect(container.querySelector("h1")?.textContent).toBe(
      "Pedido mokai-panaderia-cafe"
    );
  });
  it("keeps the landing page available as a secondary public page", async () => {
    await render("/le-mokai");
    expect(container.querySelector("h1")?.textContent).toBe(
      "landing mokai-panaderia-cafe"
    );
    expect(container.querySelector("output")?.textContent).toBe(
      "/le-mokai"
    );
  });
  it("keeps previous order and tracking URLs accessible", async () => {
    await render("/menu/mokai-panaderia-cafe/pedido/previous-code");
    expect(container.querySelector("h1")?.textContent).toBe(
      "Seguimiento público"
    );
  });
});
