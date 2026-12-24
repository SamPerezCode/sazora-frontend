import { MenuLoader } from "../components/MenuLoader";
import { slugSchema } from "../schemas/public-menu.schema";
import { useParams } from "react-router";
import "../public-menu.css";

export function PublicMenuPage({
  slug: fixedSlug,
}: {
  slug?: string;
}) {
  const { businessSlug = "" } = useParams();
  const slug = fixedSlug ?? businessSlug;

  if (!slugSchema.safeParse(slug).success) {
    return (
      <main className="pm-root pm-loading">
        El enlace no es válido.
      </main>
    );
  }

  return <MenuLoader key={slug} slug={slug} />;
}
