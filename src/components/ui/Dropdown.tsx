import { Children, forwardRef, isValidElement, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode, SelectHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A styled drop-in for <select> (same props, same `<option>` children, same
 * `onChange(e) → e.target.value`). A real <select> stays in the DOM, visually
 * hidden, and is what every change goes through: picking an item sets its
 * value and dispatches a genuine `change` event, so React's onChange, form
 * submission, `required` and `name` all behave exactly as before — only the
 * look changes. The list is portalled to <body> so a table's overflow or a
 * card's rounded clip can never cut it off.
 */

interface Opt {
  value: string;
  label: string;
  disabled: boolean;
}

interface OptionProps {
  value?: string | number | readonly string[];
  disabled?: boolean;
  children?: ReactNode;
}

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function collect(children: ReactNode, out: Opt[]): Opt[] {
  Children.forEach(children, (child) => {
    if (!isValidElement<OptionProps>(child)) return;
    if (child.type === "option") {
      const label = textOf(child.props.children).trim();
      out.push({
        value: child.props.value != null ? String(child.props.value) : label,
        label,
        disabled: Boolean(child.props.disabled),
      });
    } else {
      // fragments and <optgroup>: their options count too
      collect(child.props.children, out);
    }
  });
  return out;
}

/** width / outer-spacing classes belong on the wrapper, the rest on the button */
const OUTER = /^(?:[a-z]+:)*(?:w-|min-w-|max-w-|flex-|shrink|grow|basis-|col-span|self-|m[tblrsexy]?-|-m[tblrsexy]?-)/;

const SEARCH_FROM = 12;
const LIST_MAX = 320;

const setNativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;

interface Placement {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  width: number;
  maxHeight: number;
  dir: "ltr" | "rtl";
}

export const Dropdown = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Dropdown(
  { className, children, value, defaultValue, disabled, id, "aria-label": ariaLabel, "aria-labelledby": ariaLabelledBy, title, ...rest },
  ref,
) {
  const selectRef = useRef<HTMLSelectElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => selectRef.current as HTMLSelectElement);
  const listId = useId();

  const options = useMemo(() => collect(children, []), [children]);
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue != null ? String(defaultValue) : "");
  const current = controlled ? String(value) : inner;
  // a value matching no option shows the first one — what a native select does
  const selected = options.find((o) => o.value === current) ?? options[0];

  const [place, setPlace] = useState<Placement | null>(null);
  const open = place !== null;
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const typed = useRef({ text: "", at: 0 });

  const searchable = options.length >= SEARCH_FROM;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  const outer = (className ?? "").split(/\s+/).filter((c) => c && OUTER.test(c));
  const innerCls = (className ?? "").split(/\s+/).filter((c) => c && !OUTER.test(c));
  const sized = outer.some((c) => /(?:^|:)(?:w-|flex-1|grow|basis-)/.test(c));

  function show() {
    const button = buttonRef.current;
    if (!button || disabled) return;
    const r = button.getBoundingClientRect();
    const dir = getComputedStyle(button).direction === "rtl" ? "rtl" : "ltr";
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const wanted = Math.min(LIST_MAX, options.length * 42 + (searchable ? 56 : 12));
    const up = below < wanted && above > below;
    const width = Math.min(Math.max(r.width, 200), window.innerWidth - 24);
    setPlace({
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      ...(dir === "rtl"
        ? { right: Math.max(12, window.innerWidth - r.right) }
        : { left: Math.min(r.left, window.innerWidth - width - 12) }),
      width,
      maxHeight: Math.max(160, Math.min(LIST_MAX, up ? above : below)),
      dir,
    });
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === selected?.value)));
  }

  function hide(refocus = true) {
    setPlace(null);
    if (refocus) buttonRef.current?.focus();
  }

  function choose(opt: Opt | undefined) {
    if (!opt || opt.disabled) return;
    const el = selectRef.current;
    if (el && opt.value !== current) {
      // through the real element: React's onChange sees a genuine change event
      setNativeValue?.call(el, opt.value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
      if (!controlled) setInner(opt.value);
    }
    hide();
  }

  function step(from: number, delta: number): number {
    const n = visible.length;
    if (n === 0) return 0;
    let i = from;
    for (let k = 0; k < n; k++) {
      i = (i + delta + n) % n;
      if (!visible[i].disabled) return i;
    }
    return from;
  }

  function onKey(e: KeyboardEvent) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => step(i, 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => step(i, -1));
        break;
      case "Home":
        if (!searchable) {
          e.preventDefault();
          setActive(step(-1, 1));
        }
        break;
      case "End":
        if (!searchable) {
          e.preventDefault();
          setActive(step(visible.length, -1));
        }
        break;
      case "Enter":
        e.preventDefault();
        choose(visible[active]);
        break;
      case " ":
        if (!searchable) {
          e.preventDefault();
          choose(visible[active]);
        }
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation(); // a dropdown inside a modal closes itself, not the modal
        hide();
        break;
      case "Tab":
        hide(false);
        break;
      default:
        // type-to-jump, like a native select
        if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const now = Date.now();
          const t = typed.current;
          t.text = now - t.at < 600 ? t.text + e.key.toLowerCase() : e.key.toLowerCase();
          t.at = now;
          const hit = visible.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(t.text));
          if (hit >= 0) setActive(hit);
        }
    }
  }

  // close when the page scrolls under it, the window resizes, or a click lands elsewhere
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (listRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setPlace(null);
    };
    const scrolled = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return;
      setPlace(null);
    };
    const resized = () => setPlace(null);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", resized);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, active, query]);

  const style: CSSProperties | undefined = place
    ? { top: place.top, bottom: place.bottom, left: place.left, right: place.right, width: place.width }
    : undefined;

  return (
    <div className={cn("relative", !sized && "w-full", ...outer)}>
      <button
        ref={buttonRef}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && !searchable && visible[active] ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        title={title}
        disabled={disabled}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onKey}
        className={cn(
          "ui-field ui-dropdown flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-panel px-4 py-2.5 text-start text-sm text-ink transition cursor-pointer",
          "focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-50",
          open && "border-brand ring-2 ring-brand/20",
          ...innerCls,
        )}
      >
        <span className={cn("min-w-0 truncate", !selected?.label && "text-muted")}>{selected?.label || "—"}</span>
        <ChevronDown
          size={16}
          aria-hidden
          className={cn("shrink-0 text-brand/80 transition-transform duration-200", open && "rotate-180")}
        />
      </button>

      {/* the real control: value, name, required and onChange all live here */}
      <select
        ref={selectRef}
        value={controlled ? value : undefined}
        defaultValue={controlled ? undefined : defaultValue}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onFocus={() => buttonRef.current?.focus()}
        {...rest}
      >
        {children}
      </select>

      {open &&
        place &&
        createPortal(
          <div
            ref={listRef}
            dir={place.dir}
            style={style}
            className="ui-dropdown-pop fixed z-[90] flex flex-col overflow-hidden rounded-2xl border border-brand/25 bg-panel text-[0.9375rem] text-ink shadow-[0_28px_70px_-18px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(255_255_255/0.04)]"
            // keep focus on the button (or the search field) while clicking options
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).tagName !== "INPUT") e.preventDefault();
            }}
          >
            {searchable && (
              <div className="flex shrink-0 items-center gap-2 border-b border-line/70 px-3.5 py-2.5">
                <Search size={15} className="shrink-0 text-muted" aria-hidden />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onKey}
                  role="combobox"
                  aria-expanded
                  aria-controls={listId}
                  aria-activedescendant={visible[active] ? `${listId}-${active}` : undefined}
                  aria-label={ariaLabel ?? "Rechercher"}
                  placeholder="…"
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70"
                />
              </div>
            )}
            <div
              id={listId}
              role="listbox"
              className="overflow-y-auto overscroll-contain p-1.5"
              style={{ maxHeight: place.maxHeight - (searchable ? 48 : 0) }}
            >
              {visible.length === 0 && <p className="px-3 py-2.5 text-sm text-muted">—</p>}
              {visible.map((o, i) => {
                const isSel = o.value === selected?.value;
                return (
                  <div
                    key={`${o.value}-${i}`}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={isSel}
                    aria-disabled={o.disabled || undefined}
                    data-active={i === active}
                    onMouseEnter={() => !o.disabled && setActive(i)}
                    onClick={() => choose(o)}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 leading-snug transition-colors",
                      o.disabled ? "cursor-not-allowed opacity-40" : "cursor-pointer",
                      i === active && !o.disabled && "bg-brand/12",
                      isSel ? "font-semibold text-brand" : "text-ink",
                    )}
                  >
                    <span className="min-w-0">{o.label || "—"}</span>
                    {isSel && <Check size={15} className="shrink-0" aria-hidden />}
                  </div>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
});
