import geo from "~/lib/trail-geo.json";
import { dotRadius, projectCity, type HostCity } from "~/lib/trail";

const offMap = geo.offMap as Record<string, readonly number[]>;
const coords = geo.cities as Record<string, readonly number[]>;

/** A city's place on the map: pinned at the edge when it lies off the map, else projected from its coordinates. */
function pointFor(city: string): readonly number[] | undefined {
  const pinned = offMap[city];
  if (pinned) return pinned;
  const ll = coords[city];
  return ll && projectCity(ll[0]!, ll[1]!, geo.projection.affine);
}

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

const NAMES: Record<string, string> = {
  Monterrey: "Monterrey, Mexico",
  "New Orleans": "New Orleans →",
};

const plural = (n: number) => `${n} ${n === 1 ? "meeting" : "meetings"}`;

/**
 * Texas with a dot per host city, drawn on the server so it reads without scripts. Dot area grows with the number
 * of meetings hosted; hovering a dot lists its years. The trail-map island (app/islands/trail-map.ts) adds a Play
 * button that redraws the map year by year, from what each dot carries: its years and the radius for each count.
 */
export function TrailMap({ cities }: { cities: HostCity[] }) {
  const [w, h] = geo.viewBox;
  return (
    <figure className="trail-map" data-island="trail-map">
      <div className="trail-map-controls" />
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-labelledby="trail-map-title trail-map-desc">
        <title id="trail-map-title">Map of Texas with every host city of the Texas Branch</title>
        <desc id="trail-map-desc">
          {cities.map((c) => `${c.city}, ${plural(c.years.length)}`).join("; ")}
        </desc>
        <path className="trail-map-texas" d={geo.texas} />
        {cities.map(({ city, years }) => {
          const p = pointFor(city);
          if (!p) return null;
          const label = LABELS[city];
          return (
            <g
              key={city}
              data-city={city}
              data-years={[...years].reverse().join(",")}
              data-radii={years.map((_, i) => dotRadius(i + 1).toFixed(1)).join(",")}
            >
              <circle className="trail-map-dot" cx={p[0]} cy={p[1]} r={dotRadius(years.length)}>
                <title>{`${city}: ${[...years].reverse().join(", ")}`}</title>
              </circle>
              {label ? (
                <text
                  className="trail-map-label"
                  x={p[0] + label[0]}
                  y={p[1] + label[1]}
                  textAnchor={label[2]}
                >
                  {NAMES[city] ?? city}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <figcaption className="cap-muted">
        Dot size shows how many meetings a city has hosted. Hover a dot to see its years. New
        Orleans (2013, with the South Central Branch) lies off the edge of the map.
      </figcaption>
    </figure>
  );
}
