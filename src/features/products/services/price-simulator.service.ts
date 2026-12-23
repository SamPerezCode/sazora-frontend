import type { AuthSession } from "../../auth/types/auth.types";
import { hasPermission } from "../../auth/utils/permissions";
import { getProductCatalog } from "./product.service";
import { loadInventoryWorkspace } from "../../inventory/services/inventory-location.service";
import { loadLinks } from "../../inventory/services/inventory-workspace";
import {
  listRecipes,
  getRecipe,
} from "../../inventory/components/production/services/production.catalog";

export async function loadPriceSimulator(
  session: AuthSession,
  signal: AbortSignal
) {
  const catalog = await getProductCatalog(
    session.accessToken,
    signal,
    false
  );
  if (
    catalog.products.some(
      (product) => product.businessId !== session.business.id
    )
  )
    throw new Error("El catálogo no corresponde al negocio actual.");
  const warnings: string[] = [];
  const optional = async <T>(
    load: () => Promise<T>,
    fallback: T,
    message: string
  ): Promise<T> => {
    try {
      return await load();
    } catch (error) {
      if (signal.aborted) throw error;
      warnings.push(message);
      return fallback;
    }
  };
  const [workspace, links, recipes] = await Promise.all([
    hasPermission(session, "inventory.balances.read") &&
    hasPermission(session, "inventory.items.read")
      ? optional(
          () => loadInventoryWorkspace(session, signal),
          null,
          "No se pudieron consultar los costos valorados del inventario."
        )
      : Promise.resolve(null),
    hasPermission(session, "inventory.links.manage")
      ? optional(
          () => loadLinks(session, signal),
          [],
          "No se pudieron consultar los vínculos entre productos e inventario."
        )
      : Promise.resolve([]),
    session.authorization.roles.includes("ADMIN")
      ? optional(
          async () => {
            const summaries = (
              await listRecipes(session, signal)
            ).filter((recipe) => recipe.isActive);
            const result = [];
            for (const summary of summaries)
              result.push(
                await getRecipe(session, signal, summary.id)
              );
            return result;
          },
          [],
          "No se pudieron consultar las recetas de producción."
        )
      : Promise.resolve([]),
  ]);
  return {
    products: catalog.products,
    workspace,
    links,
    recipes,
    warnings,
  };
}

export type PriceSimulatorData = Awaited<
  ReturnType<typeof loadPriceSimulator>
>;
