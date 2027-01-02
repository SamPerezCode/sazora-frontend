import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import type { SelectFieldProps } from "./SelectField";

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .trim();

// Variante buscable del mismo control: conserva colores, opciones y contrato.
export function SearchableSelectField({
  id,
  label,
  value,
  options,
  onValueChange,
  placeholder = "Selecciona una opción",
  disabled = false,
  required,
  name,
  error,
  describedBy,
  hideLabel,
  className = "",
  contentClassName = "",
  contentStyle,
  searchPlaceholder = "Buscar…",
}: SelectFieldProps) {
  const generated = useId();
  const triggerId = id ?? generated;
  const labelId = triggerId + "-label",
    listId = triggerId + "-list";
  const wrapper = useRef<HTMLDivElement>(null),
    popup = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [active, setActive] = useState(0);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [placement, setPlacement] = useState<CSSProperties>({});
  const filtered = options.filter((option) =>
    normalize(option.label).includes(normalize(query)),
  );
  const current = options.find((option) => option.value === value);
  const activeOption = filtered[active];
  const popupOpen = open && !disabled;
  useLayoutEffect(() => {
    if (!popupOpen || !container) return;
    const position = () => {
      const anchor = trigger.current?.getBoundingClientRect();
      if (!anchor) return;
      const viewport = window.visualViewport;
      const topEdge = (viewport?.offsetTop ?? 0) + 8;
      const leftEdge = (viewport?.offsetLeft ?? 0) + 8;
      const bottomEdge =
        topEdge + (viewport?.height ?? window.innerHeight) - 16;
      const rightEdge = leftEdge + (viewport?.width ?? window.innerWidth) - 16;
      const below = Math.max(0, bottomEdge - anchor.bottom - 6);
      const above = Math.max(0, anchor.top - topEdge - 6);
      const upward = below < 220 && above > below;
      const height = Math.min(320, upward ? above : below);
      const width = Math.max(0, Math.min(anchor.width, rightEdge - leftEdge));
      setPlacement({
        position: "fixed",
        left: Math.max(leftEdge, Math.min(anchor.left, rightEdge - width)),
        top: upward ? undefined : anchor.bottom + 6,
        bottom: upward ? window.innerHeight - anchor.top + 6 : undefined,
        width,
        maxWidth: width,
        maxHeight: height,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        zIndex: 1000,
      });
    };
    position();
    const scroll = (event: Event) => {
      if (!popup.current?.contains(event.target as Node)) position();
    };
    window.addEventListener("resize", position);
    document.addEventListener("scroll", scroll, true);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", scroll, true);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [popupOpen, container]);
  useEffect(() => {
    if (!popupOpen) return;
    input.current?.focus();
    const closeOutside = (event: Event) => {
      if (
        !wrapper.current?.contains(event.target as Node) &&
        !popup.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [popupOpen]);
  useEffect(() => {
    if (popupOpen)
      document
        .getElementById(`${listId}-${active}`)
        ?.scrollIntoView?.({ block: "nearest" });
  }, [active, listId, popupOpen]);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  function choose(next: (typeof options)[number] | undefined) {
    if (!next || next.disabled) return;
    onValueChange(next.value);
    close();
  }
  function show() {
    if (!disabled) {
      setContainer(
        trigger.current?.closest("dialog") ??
          (document.fullscreenElement instanceof HTMLElement
            ? document.fullscreenElement
            : (wrapper.current ?? document.body)),
      );
      setQuery("");
      setActive(0);
      setOpen(true);
    }
  }
  return (
    <div
      ref={wrapper}
      className={`select-field select-field--searchable ${className}`}
      data-open={popupOpen || undefined}
    >
      <label
        id={labelId}
        htmlFor={triggerId}
        className={hideLabel ? "sr-only" : "select-field-label"}
      >
        {label}
      </label>
      {name && (
        <input type="hidden" name={name} value={value} disabled={disabled} />
      )}
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        role="combobox"
        aria-expanded={popupOpen}
        aria-controls={listId}
        aria-haspopup="listbox"
        aria-labelledby={labelId}
        aria-required={required}
        aria-invalid={!!error}
        aria-describedby={
          [describedBy, error ? triggerId + "-error" : ""]
            .filter(Boolean)
            .join(" ") || undefined
        }
        disabled={disabled}
        className="select-field-trigger"
        data-state={popupOpen ? "open" : "closed"}
        onClick={() => (popupOpen ? close() : show())}
        onKeyDown={(event) => {
          if (["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            show();
          }
          if (event.key === "Escape" && popupOpen) {
            event.stopPropagation();
            close();
          }
        }}
      >
        <span>{current?.label ?? placeholder}</span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {popupOpen &&
        container &&
        createPortal(
          <div
            ref={popup}
            className={`select-field-content select-field-search-content ${contentClassName}`}
            style={{ ...contentStyle, ...placement }}
          >
            <div className="select-field-search" style={{ flexShrink: 0 }}>
              <Search size={16} aria-hidden />
              <input
                ref={input}
                type="search"
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
                value={query}
                aria-controls={listId}
                aria-activedescendant={
                  activeOption && !activeOption.disabled
                    ? `${listId}-${active}`
                    : undefined
                }
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    close();
                  }
                  if (event.key === "Enter") {
                    event.preventDefault();
                    choose(activeOption);
                  }
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    const direction = event.key === "ArrowDown" ? 1 : -1;
                    for (let step = 1; step <= filtered.length; step++) {
                      const next =
                        (active + direction * step + filtered.length) %
                        filtered.length;
                      if (!filtered[next].disabled) {
                        setActive(next);
                        break;
                      }
                    }
                  }
                }}
              />
            </div>
            <div
              id={listId}
              role="listbox"
              aria-labelledby={labelId}
              className="select-field-search-options"
              style={{ minHeight: 0, maxHeight: "none", flex: "1 1 auto" }}
            >
              {filtered.map((option, index) => (
                <button
                  key={option.value}
                  id={`${listId}-${index}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={option.value === value}
                  disabled={option.disabled}
                  className="select-field-option"
                  data-highlighted={index === active || undefined}
                  data-state={option.value === value ? "checked" : "unchecked"}
                  onMouseEnter={() => setActive(index)}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                >
                  <span>{option.label}</span>
                  {option.value === value && (
                    <span className="select-field-check">
                      <Check size={16} aria-hidden />
                    </span>
                  )}
                </button>
              ))}
              {!filtered.length && (
                <p role="status" className="select-field-search-empty">
                  Sin coincidencias
                </p>
              )}
            </div>
          </div>,
          container,
        )}
      {error && (
        <p id={`${triggerId}-error`} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
