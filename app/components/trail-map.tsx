import geo from "~/lib/trail-geo.json";
import { SEASON_LABELS, type Season } from "~/lib/vocab";
import { dotRadius, MAP_SIZE, mapPoint } from "~/lib/trail";

export type MapCity = {
  id: string;
  name: string;
  label: string;
  latitude: number;
  longitude: number;
  meetings: ReadonlyArray<{ year: number; season: Season }>;
};

// Label offset from the dot: [dx, dy, anchor]. Cities not listed here get no label (the grid below names them all).
const LABELS: Record<string, readonly [number, number, "start" | "middle" | "end"]> = {
  Austin: [-16, -14, "end"],
  "San Antonio": [-14, 30, "end"],
  Galveston: [14, 34, "start"],
  Houston: [16, -14, "start"],
  Dallas: [18, -14, "start"],
  "El Paso": [0, -24, "middle"],
  Lubbock: [0, -24, "middle"],
  Monterrey: [18, 10, "start"],
  "Corpus Christi": [16, 10, "start"],
  Tyler: [16, -10, "start"],
  Abilene: [-16, -12, "end"],
  "College Station": [16, 8, "start"],
  Junction: [-16, -12, "end"],
  "New Orleans": [-4, -26, "end"],
  Waco: [16, 8, "start"],
};

const plural = (n: number) => `${n} ${n === 1 ? "meeting" : "meetings"}`;

/**
 * Texas with a dot per host city, drawn on the server so it reads without scripts. Dot area grows with the number
 * of meetings hosted. A city's card lists its meetings, each linking to its program or abstract book (hrefs, by
 * "<season>-<year>"). The trail-map island (app/islands/trail-map.ts) opens a card on hover, focus or tap and adds a
 * Play button that redraws the map year by year, from what each city carries: its years and the radius for each count.
 */
export function TrailMap({ cities, hrefs }: { cities: MapCity[]; hrefs: Record<string, string> }) {
  const { width, height } = MAP_SIZE;
  return (
    <figure className="trail-map" data-island="trail-map">
      <div className="trail-map-controls" />
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-labelledby="trail-map-title trail-map-desc"
      >
        <title id="trail-map-title">Map of Texas with every host city of the Texas Branch</title>
        <desc id="trail-map-desc">
          {cities.map((c) => `${c.label}, ${plural(c.meetings.length)}`).join("; ")}
        </desc>
        <path className="trail-map-texas" d={geo.texas} />
        {cities.map((c) => {
          const p = mapPoint(c.latitude, c.longitude, geo.projection.affine);
          const label = LABELS[c.name];
          const years = c.meetings.map((m) => m.year).sort((a, b) => a - b);
          return (
            <g
              key={c.id}
              data-city={c.id}
              data-x={p.x.toFixed(1)}
              data-y={p.y.toFixed(1)}
              data-years={years.join(",")}
              data-radii={years.map((_, i) => dotRadius(i + 1).toFixed(1)).join(",")}
            >
              <circle
                className="trail-map-dot"
                cx={p.x}
                cy={p.y}
                r={dotRadius(years.length)}
                tabIndex={0}
                role="button"
                aria-label={`${c.label}: ${plural(years.length)}`}
              />
              {label ? (
                <text
                  className="trail-map-label"
                  x={p.x + label[0]}
                  y={p.y + label[1]}
                  textAnchor={label[2]}
                >
                  {p.offMap ? `${c.label} →` : c.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {cities.map((c) => (
        <div key={c.id} className="trail-map-card" data-card={c.id} hidden>
          <strong>{c.label}</strong>
          <ul>
            {[...c.meetings]
              .sort((a, b) => b.year - a.year || a.season.localeCompare(b.season))
              .map((m) => {
                const href = hrefs[`${m.season}-${m.year}`];
                const text = `${SEASON_LABELS[m.season]} ${m.year}`;
                return (
                  <li key={`${m.season}-${m.year}`} data-year={m.year}>
                    {href ? <a href={href}>{text}</a> : text}
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
      <figcaption className="cap-muted">
        Dot size shows how many meetings a city has hosted. Hover or tap a dot to see its meetings.
        A place beyond the map, such as New Orleans, is marked at the edge.
      </figcaption>
    </figure>
  );
}
