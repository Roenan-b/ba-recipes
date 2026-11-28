import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from "react";
import { GripIcon } from "./Icons";

interface DragState {
  from: number;
  /** Final index the row would land at if dropped now. */
  to: number;
}

interface Props<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  onMove: (from: number, to: number) => void;
  /** Accessible name of the row for the drag handle, e.g. "ingredient 2". */
  handleLabel: (item: T, index: number) => string;
  renderItem: (item: T, index: number, handle: ReactNode) => ReactNode;
  className?: string;
}

/**
 * Ordered list with a drag handle on every row (UX-6). Dragging uses pointer
 * events, so it works with a finger, a mouse or a pen. The handle also moves
 * the row with the arrow keys. Move up / Move down buttons are rendered by
 * the row itself, because dragging is hard on small screens.
 */
export function Reorderable<T>({ items, getKey, onMove, handleLabel, renderItem, className }: Props<T>) {
  const listRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const targetIndex = (from: number, clientY: number): number => {
    const rows = listRef.current?.querySelectorAll<HTMLElement>(":scope > li");
    if (!rows) return from;
    let to = 0;
    rows.forEach((row, i) => {
      if (i === from) return;
      const rect = row.getBoundingClientRect();
      if (rect.top + rect.height / 2 < clientY) to += 1;
    });
    return to;
  };

  const handleFor = (item: T, index: number): ReactNode => (
    <button
      type="button"
      className="icon-button drag-handle"
      aria-label={`Drag to reorder ${handleLabel(item, index)}`}
      title="Drag to move"
      onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ from: index, to: index });
      }}
      onPointerMove={(e: PointerEvent<HTMLButtonElement>) => {
        if (!drag) return;
        const to = targetIndex(drag.from, e.clientY);
        if (to !== drag.to) setDrag({ ...drag, to });
      }}
      onPointerUp={() => {
        if (drag && drag.to !== drag.from) onMove(drag.from, drag.to);
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
        if (e.key === "ArrowUp" && index > 0) {
          e.preventDefault();
          onMove(index, index - 1);
        } else if (e.key === "ArrowDown" && index < items.length - 1) {
          e.preventDefault();
          onMove(index, index + 1);
        }
      }}
    >
      <GripIcon />
    </button>
  );

  // Original index of the row that the dragged row would be dropped in front of.
  let dropBefore: number | null = null;
  let dropAtEnd = false;
  if (drag && drag.to !== drag.from) {
    const rest = items.map((_, i) => i).filter((i) => i !== drag.from);
    if (drag.to >= rest.length) dropAtEnd = true;
    else dropBefore = rest[drag.to] ?? null;
  }

  return (
    <ol ref={listRef} className={`${className ?? ""} ${dropAtEnd ? "drop-at-end" : ""}`}>
      {items.map((item, index) => (
        <li
          key={getKey(item)}
          className={[
            drag?.from === index ? "is-dragging" : "",
            dropBefore === index ? "drop-before" : "",
          ].join(" ")}
        >
          {renderItem(item, index, handleFor(item, index))}
        </li>
      ))}
    </ol>
  );
}
