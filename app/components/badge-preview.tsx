import { useEffect, useRef, useState } from "react";
import { LOGO_GROUPS, LOGO_VIEWBOX } from "~/lib/badge-logo";
import {
  elementStyle,
  layoutBadge,
  textStyle,
  type FaceElement,
  type FacePerson,
} from "~/lib/badge-face";
import { LETTER, planSlots, slotBox, type BadgeSheet } from "~/lib/badge-sheets";

// A property name from the face's CSS (kebab-case) as React's style key.
const camel = (name: string) =>
  name
    .replace(/^-webkit-/, "Webkit-")
    .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
const style = (css: Record<string, string>) =>
  Object.fromEntries(Object.entries(css).map(([name, value]) => [camel(name), value]));

function Element({ el }: { el: FaceElement }) {
  if (el.kind === "rect") return <div style={style(elementStyle(el))} />;
  if (el.kind === "logo") {
    return (
      <div style={style(elementStyle(el))}>
        <svg viewBox={LOGO_VIEWBOX} width="100%" height="100%" aria-hidden="true">
          {LOGO_GROUPS.map((group) => (
            <g
              key={group.fill + group.paths[0]}
              fill={group.fill}
              transform={group.transform ?? undefined}
            >
              {group.paths.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
          ))}
        </svg>
      </div>
    );
  }
  if (el.kind === "qr") {
    return (
      <svg
        style={style(elementStyle(el))}
        viewBox={`0 0 ${el.modules} ${el.modules}`}
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        <path d={el.path} fill="#000" />
      </svg>
    );
  }
  return (
    <div style={style(elementStyle(el))}>
      <span style={style(textStyle(el))}>{el.text}</span>
    </div>
  );
}

/**
 * The first sheet of the print at its true proportions, drawn from the same boxes the PDF uses (badge-face.ts), scaled to the
 * width it has. The slots before the first empty one are left blank, as on the sheet in the printer.
 */
export function SheetPreview({
  meeting,
  sheet,
  offset,
  startSlot,
  faces,
  cutLines,
}: {
  meeting: string;
  sheet: BadgeSheet;
  offset: { x: number; y: number };
  startSlot: number;
  faces: (FacePerson | null)[];
  cutLines: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.4);
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () => setScale(node.clientWidth / (LETTER.width * 96));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const slots = planSlots(sheet, startSlot, faces);
  return (
    <div
      ref={frame}
      className="badge-preview"
      role="img"
      aria-label={`The first sheet: ${slots.filter((slot) => slot !== undefined).length} of ${slots.length} inserts have a badge`}
    >
      <div
        className="badge-preview-page"
        style={{
          transform: `scale(${scale})`,
          width: `${LETTER.width}in`,
          height: `${LETTER.height}in`,
        }}
      >
        {slots.map((entry, index) => {
          if (entry === undefined) return null;
          const box = slotBox(sheet, index + 1, offset);
          return (
            <div
              key={index}
              className="badge-preview-insert"
              data-cut={cutLines ? "" : undefined}
              style={{
                left: `${box.left}in`,
                top: `${box.top}in`,
                width: `${box.width}in`,
                height: `${box.height}in`,
              }}
            >
              {layoutBadge(sheet, meeting, entry).map((el, at) => (
                <Element key={at} el={el} />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The sheet's inserts as buttons in their true proportions: the first empty one is chosen, those before it are used. */
export function SlotPicker({
  sheet,
  value,
  onChange,
  count,
}: {
  sheet: BadgeSheet;
  value: number;
  onChange: (slot: number) => void;
  /** How many badges there are to place from the chosen slot on. */
  count: number;
}) {
  const size = sheet.columns * sheet.rows;
  return (
    <div
      className="slot-picker"
      role="radiogroup"
      aria-label="First empty insert on the first sheet"
      style={{
        gridTemplateColumns: `repeat(${sheet.columns}, 1fr)`,
        aspectRatio: `${sheet.columns * sheet.insertWidth} / ${sheet.rows * sheet.insertHeight}`,
      }}
    >
      {Array.from({ length: size }, (_, index) => {
        const slot = index + 1;
        const state = slot < value ? "used" : slot - value < count ? "filled" : "empty";
        return (
          <button
            key={slot}
            type="button"
            role="radio"
            aria-checked={slot === value}
            aria-label={`Insert ${slot}, row ${Math.floor(index / sheet.columns) + 1}, column ${(index % sheet.columns) + 1}${state === "used" ? ", already used" : slot === value ? ", first empty insert" : ""}`}
            data-state={state}
            data-chosen={slot === value ? "" : undefined}
            onClick={() => onChange(slot)}
          >
            {slot}
          </button>
        );
      })}
    </div>
  );
}
