import type { PublicMenu } from "../schemas/public-menu.schema";

export function tvMenuSlides(menu: PublicMenu) {
  return [...menu.categories]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .flatMap((category) => {
      const slides = [];
      for (
        let offset = 0;
        offset < category.products.length;
        offset += 5
      ) {
        slides.push({
          id: `${category.id}-${offset}`,
          category: category.name,
          products: category.products.slice(offset, offset + 5),
        });
      }
      return slides;
    });
}
