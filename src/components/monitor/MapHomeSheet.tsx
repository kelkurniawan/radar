"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

export type HomeTab = "laporan" | "pengingat" | "armada" | "info";
export type SheetSnap = "peek" | "half" | "full";

export const HOME_TABS: ReadonlyArray<{ id: HomeTab; label: string }> = [
  { id: "laporan", label: "Laporan" },
  { id: "pengingat", label: "Pengingat" },
  { id: "armada", label: "Armada" },
  { id: "info", label: "Info" },
];

/** Must stay in sync with --rk-sheet-peek in globals.css (handle row + tab row). */
export const SHEET_PEEK_PX = 90;

const SNAP_ORDER: readonly SheetSnap[] = ["peek", "half", "full"];

export interface MapHomeSheetProps {
  tab: HomeTab;
  onTabChange: (tab: HomeTab) => void;
  snap: SheetSnap;
  onSnapChange: (snap: SheetSnap) => void;
  isDesktop: boolean;
  /** Status banners rendered above the tab content when the sheet is expanded. */
  banners?: ReactNode;
  children: ReactNode;
}

/**
 * Draggable bottom sheet on phones that becomes a floating side panel on desktop.
 * Snap points: peek (tabs only), half, full. Drag, tap, and keyboard all move between
 * the same snap points, and content scrolls inside the sheet instead of the document.
 */
export function MapHomeSheet({
  tab,
  onTabChange,
  snap,
  onSnapChange,
  isDesktop,
  banners,
  children,
}: MapHomeSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const dragRef = useRef<{ id: number; startY: number; startH: number; lastH: number } | null>(null);
  const movedRef = useRef(false);
  const suppressClickRef = useRef(false);
  const [containerH, setContainerH] = useState(0);
  const [dragHeight, setDragHeight] = useState<number | null>(null);

  useEffect(() => {
    const parent = sheetRef.current?.parentElement;
    if (!parent) return undefined;
    const update = () => setContainerH(parent.clientHeight);
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  const heights = useMemo(() => {
    const base = containerH > 0 ? containerH : 700;
    const full = Math.max(SHEET_PEEK_PX + 120, base - 8);
    const half = Math.min(full, Math.max(SHEET_PEEK_PX + 60, Math.round(base * 0.56)));
    return { peek: SHEET_PEEK_PX, half, full };
  }, [containerH]);

  const snapHeight = useCallback((value: SheetSnap) => heights[value], [heights]);

  const activeTab = HOME_TABS.find((item) => item.id === tab) ?? HOME_TABS[0];
  const visibleHeight = dragHeight ?? snapHeight(snap);
  const dragging = dragHeight !== null;
  const contentHidden = !isDesktop && snap === "peek" && !dragging;

  const selectTab = useCallback(
    (next: HomeTab) => {
      onTabChange(next);
      if (!isDesktop && snap === "peek") onSnapChange("half");
    },
    [isDesktop, onSnapChange, onTabChange, snap],
  );

  const moveSnap = useCallback(
    (direction: 1 | -1) => {
      const index = SNAP_ORDER.indexOf(snap);
      const next = SNAP_ORDER[Math.min(SNAP_ORDER.length - 1, Math.max(0, index + direction))];
      onSnapChange(next);
    },
    [onSnapChange, snap],
  );

  const handleDragPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (isDesktop) return;
    const rect = sheetRef.current?.getBoundingClientRect();
    const startH = rect?.height ?? snapHeight(snap);
    movedRef.current = false;
    suppressClickRef.current = true;
    dragRef.current = { id: event.pointerId, startY: event.clientY, startH, lastH: startH };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // pointer capture can fail if the pointer already ended
    }
    setDragHeight(startH);
  };

  const handleDragPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const next = Math.min(
      heights.full,
      Math.max(heights.peek, drag.startH + (drag.startY - event.clientY)),
    );
    if (Math.abs(next - drag.startH) > 8) movedRef.current = true;
    drag.lastH = next;
    setDragHeight(next);
  };

  const finishDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // capture was already released
    }
    setDragHeight(null);
    if (event.type === "pointercancel") return;
    if (!movedRef.current) {
      // A plain tap cycles to the next snap point.
      const index = SNAP_ORDER.indexOf(snap);
      onSnapChange(SNAP_ORDER[(index + 1) % SNAP_ORDER.length]);
      return;
    }
    const nearest = SNAP_ORDER.reduce<SheetSnap>(
      (best, candidate) =>
        Math.abs(snapHeight(candidate) - drag.lastH) < Math.abs(snapHeight(best) - drag.lastH)
          ? candidate
          : best,
      "peek",
    );
    onSnapChange(nearest);
  };

  const handleHandleClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    // Keyboard activation (Enter or Space) cycles the same way a tap does.
    const index = SNAP_ORDER.indexOf(snap);
    onSnapChange(SNAP_ORDER[(index + 1) % SNAP_ORDER.length]);
  };

  const handleDragKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      suppressClickRef.current = false;
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveSnap(1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      moveSnap(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      onSnapChange("peek");
    } else if (event.key === "End") {
      event.preventDefault();
      onSnapChange("full");
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % HOME_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + HOME_TABS.length) % HOME_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = HOME_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = HOME_TABS[nextIndex];
    selectTab(next.id);
    tabRefs.current[nextIndex]?.focus();
  };

  const handleLabel =
    snap === "peek"
      ? `Perluas panel ${activeTab.label}`
      : snap === "half"
        ? `Perluas panel ${activeTab.label} ke layar penuh`
        : `Perkecil panel ${activeTab.label}`;

  return (
    <div
      ref={sheetRef}
      data-testid="map-sheet"
      data-snap={snap}
      style={{ "--rk-sheet-h": `${visibleHeight}px` } as CSSProperties}
      className={[
        "absolute inset-x-0 bottom-0 z-40 flex flex-col overflow-hidden rounded-t-[20px] border-t border-line bg-card shadow-[0_-18px_40px_-28px_rgba(18,33,27,0.45)]",
        "h-[var(--rk-sheet-h)] lg:inset-x-auto lg:bottom-3 lg:left-auto lg:right-3 lg:top-[calc(var(--rk-map-top)+4px)] lg:h-auto lg:w-[var(--rk-panel-w)] lg:rounded-[20px] lg:border lg:shadow-panel",
        dragging
          ? ""
          : "motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-out",
      ].join(" ")}
    >
      <div className="flex shrink-0 items-center justify-between px-1.5 lg:hidden">
        <span className="size-11" aria-hidden="true" />
        <button
          type="button"
          data-testid="map-sheet-handle"
          aria-label={handleLabel}
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onClick={handleHandleClick}
          onKeyDown={handleDragKeyDown}
          className="flex h-11 min-w-0 flex-1 touch-none cursor-grab items-center justify-center rounded-full active:cursor-grabbing"
        >
          <span aria-hidden="true" className="block h-1.5 w-10 rounded-full bg-line" />
        </button>
        <button
          type="button"
          data-testid="map-sheet-toggle"
          aria-label={snap === "peek" ? "Perluas panel" : "Perkecil panel"}
          aria-expanded={snap !== "peek"}
          onClick={() => onSnapChange(snap === "peek" ? "half" : "peek")}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-sand hover:text-ink"
        >
          {snap === "peek" ? (
            <ChevronUp className="size-5" strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <ChevronDown className="size-5" strokeWidth={2.4} aria-hidden="true" />
          )}
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Panel peta"
        className="flex shrink-0 items-stretch border-b border-line px-1 lg:pt-1"
      >
        {HOME_TABS.map((item, index) => {
          const active = item.id === tab;
          return (
            <button
              key={item.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`map-tab-${item.id}`}
              data-testid={`map-tab-${item.id}`}
              aria-selected={active}
              aria-controls={active ? `map-tabpanel-${item.id}` : undefined}
              tabIndex={active ? 0 : -1}
              onClick={() => selectTab(item.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={[
                "relative flex h-11 min-w-0 flex-1 items-center justify-center rounded-t-[10px] px-1 text-[12.5px] font-bold transition-colors duration-150",
                active ? "text-forest" : "text-ink/65 hover:text-ink",
              ].join(" ")}
            >
              <span className="truncate">{item.label}</span>
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-forest"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`map-tabpanel-${tab}`}
        aria-labelledby={`map-tab-${tab}`}
        className="flex min-h-0 flex-1 flex-col"
      >
        {banners ? <div className="shrink-0 px-3 pt-3">{banners}</div> : null}
        <div
          data-testid="map-sheet-scroll"
          role="region"
          tabIndex={contentHidden ? -1 : 0}
          inert={contentHidden || undefined}
          aria-label={`Isi panel ${activeTab.label}`}
          className={[
            "rk-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-3",
            contentHidden ? "invisible" : "visible",
          ].join(" ")}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
