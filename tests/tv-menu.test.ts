import { describe, expect, it } from "vitest";
import { tvMenuSlides } from "../src/features/public-menu/utils/tv-menu";
import type { PublicMenu } from "../src/features/public-menu/schemas/public-menu.schema";

describe("TV menu slides", () => {
  const products = Array.from({ length: 12 }, (_, index) => ({
    id: String(index + 1),
    name: `Producto ${index + 1}`,
    currentPrice: "10000.50",
    imageUrl: null,
    description: null,
    isOrderable: false,
    availableLocationIds: [],
  }));
  it("paginates all published products without inventing or changing prices", () => {
    const menu = {
      categories: [
        { id: "1", name: "Panes", displayOrder: 1, products },
      ],
    } as PublicMenu;
    const slides = tvMenuSlides(menu);
    expect(slides.map((slide) => slide.products.length)).toEqual([
      5, 5, 2,
    ]);
    expect(slides.flatMap((slide) => slide.products)).toEqual(
      products
    );
    expect(slides[0].products[0].currentPrice).toBe("10000.50");
    expect(new Set(slides.map((slide) => slide.id)).size).toBe(3);
  });
  it("orders categories without changing the public menu and omits empty ones", () => {
    const categories = [
      {
        id: "2",
        name: "Café",
        displayOrder: 2,
        products: [products[1]],
      },
      { id: "3", name: "Vacía", displayOrder: 0, products: [] },
      {
        id: "1",
        name: "Panes",
        displayOrder: 1,
        products: [products[0]],
      },
    ];
    const slides = tvMenuSlides({ categories } as PublicMenu);
    expect(slides.map((slide) => slide.category)).toEqual([
      "Panes",
      "Café",
    ]);
    expect(categories[0].id).toBe("2");
  });
  it("supports an empty public menu", () => {
    expect(
      tvMenuSlides({ categories: [] } as unknown as PublicMenu)
    ).toEqual([]);
  });
});
