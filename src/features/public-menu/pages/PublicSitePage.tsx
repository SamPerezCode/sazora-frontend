import { useParams } from "react-router";
import { MenuLoader } from "../components/MenuLoader";
import { slugSchema } from "../schemas/public-menu.schema";
import "../public-menu.css";
import "../public-site.css";

export function PublicSitePage({
  view,
  slug: fixedSlug,
}: {
  view: "landing" | "catalog";
  slug?: string;
}) {
  const { businessSlug = "" } = useParams();
  const slug = fixedSlug ?? businessSlug;
  if (!slugSchema.safeParse(slug).success)
    return (
      <main className="pm-root pm-loading">
        El enlace no es válido.
      </main>
    );
  return <MenuLoader key={slug + view} slug={slug} view={view} />;
}
