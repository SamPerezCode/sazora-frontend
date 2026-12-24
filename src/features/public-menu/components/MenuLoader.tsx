import type { PublicMenu } from "../schemas/public-menu.schema";
import { getPublicMenu } from "../services/public-menu.service";
import { themeFor } from "../utils/public-menu-theme";
import { MenuContent } from "./MenuContent";
import { PublicSiteContent } from "./PublicSiteContent";
import { useEffect } from "react";
import { useState } from "react";

export function MenuLoader({
  slug,
  view = "order",
}: {
  slug: string;
  view?: "order" | "landing" | "catalog";
}) {
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    attempt: number;
    data: PublicMenu | null;
    error: string;
  }>({ attempt: -1, data: null, error: "" });

  useEffect(() => {
    const controller = new AbortController();

    let running = false;
    async function load() {
      if (running || controller.signal.aborted) return;
      running = true;
      try {
        const data = await getPublicMenu(slug, controller.signal);
        if (!controller.signal.aborted) {
          setSnapshot({ attempt, data, error: "" });
        }
      } catch (cause: unknown) {
        if (!controller.signal.aborted) {
          setSnapshot((previous) => ({
            attempt,
            data: previous.data,
            error:
              cause instanceof Error
                ? cause.message
                : "No pudimos cargar el menú.",
          }));
        }
      } finally {
        running = false;
      }
    }
    void load();
    const refreshVisible = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(refreshVisible, 60000);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);

    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener(
        "visibilitychange",
        refreshVisible
      );
    };
  }, [slug, attempt]);

  const pending = snapshot.attempt !== attempt;
  const refresh = () => setAttempt((value) => value + 1);

  if (!snapshot.data) {
    return (
      <main className="pm-root pm-loading" style={themeFor()}>
        {pending ? (
          <p role="status">Cargando menú…</p>
        ) : (
          <div className="pm-stack">
            <p role="alert">{snapshot.error}</p>
            <button className="pm-primary" onClick={refresh}>
              Reintentar
            </button>
          </div>
        )}
      </main>
    );
  }

  if (view !== "order")
    return (
      <PublicSiteContent
        menu={snapshot.data}
        view={view}
        refreshing={pending}
        loadError={snapshot.error}
        onRefresh={refresh}
      />
    );

  return (
    <MenuContent
      menu={snapshot.data}
      refreshing={pending}
      loadError={snapshot.error}
      onRefresh={refresh}
    />
  );
}
