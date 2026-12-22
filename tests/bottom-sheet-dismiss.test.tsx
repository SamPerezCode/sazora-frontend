// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BottomSheet } from "../src/components/layout/BottomSheet";

it("solo cierra si el gesto empieza y termina en el fondo", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const close = vi.fn();
  const show = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(() => {});
  const hide = vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(() => {});
  try {
    await act(async () => root.render(
      <BottomSheet id="test-modal" open title="Editar" onClose={close}>
        <input defaultValue="Texto para seleccionar" />
      </BottomSheet>
    ));
    const dialog = host.querySelector("dialog")!;
    const input = host.querySelector("input")!;
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      left: 100, top: 100, right: 500, bottom: 500,
    } as DOMRect);
    const press = (target: Element, x: number) => target.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: x, clientY: 200 })
    );
    const click = (target: Element, x: number) => target.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: x, clientY: 200 })
    );
    await act(async () => { press(input, 200); click(dialog, 600); });
    expect(close).not.toHaveBeenCalled();
    await act(async () => { press(dialog, 600); click(input, 200); });
    expect(close).not.toHaveBeenCalled();
    await act(async () => { press(dialog, 600); click(dialog, 600); });
    expect(close).toHaveBeenCalledTimes(1);
    await act(async () => host.querySelector<HTMLButtonElement>(".bottom-sheet-close")!.click());
    expect(close).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    show.mockRestore();
    hide.mockRestore();
  }
});
