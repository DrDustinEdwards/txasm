import geo from "~/lib/trail-geo.json";
import type { Season } from "~/lib/vocab";
import type { CSSProperties } from "react";
import { cityButtonName, dotRadius, dotWidth, MAP_SIZE, mapPoint, meetingLabel } from "~/lib/trail";

export type MapCity = {
  id: string;
  name: string;
  label: string;
  latitude: number;
  longitude: number;
  meetings: ReadonlyArray<{ year: number; season: Season }>;
};

// Label offset from the dot: [dx, dy, anchor]. Cities not listed here get no label (the city list beside the map
// names them all). Offsets are set by eye so no two labels meet; the Dallas cluster carries one label for its six dots.
const LABELS: Record<string, readonly [number, number, "start" | "middle" | "end"]> = {
  Austin: [-24, -14, "end"],
  "San Antonio": [-14, 34, "end"],
  Galveston: [14, 34, "start"],
  Houston: [-26, 8, "end"],
  Dallas: [24, 12, "start"],
  "El Paso": [0, -26, "middle"],
  Lubbock: [0, -26, "middle"],
  Monterrey: [18, 10, "start"],
  "Corpus Christi": [18, 10, "start"],
  Tyler: [0, 40, "middle"],
  Abilene: [-18, -12, "end"],
  "College Station": [22, 28, "start"],
  Junction: [-18, -12, "end"],
  "New Orleans": [0, -40, "end"],
  Waco: [18, 8, "start"],
};
// Cities that keep their label on a narrow screen (up to 40rem): the ones with the most meetings. Below 30rem no
// label is shown at all (app/styles/trail-map.css).
const MAJOR = new Set(["Austin", "San Antonio", "Galveston", "Dallas"]);

/**
 * Texas with a dot per host city, drawn on the server so it reads without scripts. Dot area grows with the number
 * of meetings hosted. The drawing is a picture (aria-hidden): the list of branch meetings after it, which names each city, is its text alternative.
 * Over each dot sits a real button (24 px or more, invisible, so the dot itself stays small) that opens the city's
 * card: its meetings, each linking to its program or abstract book (hrefs, by "<season>-<year>"). Each button is
 * followed in the DOM by its own card, so Tab goes from the button into the card's links. The buttons are hidden
 * until the trail-map island (app/islands/trail-map.ts) starts, so without scripts nothing is a dead control. The
 * island also adds a Play button that redraws the map year by year.
 */
export function TrailMap({ cities, hrefs }: { cities: MapCity[]; hrefs: Record<string, string> }) {
  const { width, height } = MAP_SIZE;
  return (
    <figure className="trail-map" data-island="trail-map" aria-describedby="trail-map-alt">
      <p id="trail-map-alt" className="cap-sr-only">
        This map is a picture of the list of branch meetings after it, which names every meeting's
        city. Each dot is a button that opens that city's meetings.
      </p>
      <a className="cap-sr-only-focusable" href="#meetings-heading">
        Skip the map to the list of branch meetings
      </a>
      <div className="trail-map-controls" />
      <div className="trail-map-stage">
        <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
          <path className="trail-map-texas" d={geo.texas} />
          {cities.map((c) => {
            const p = mapPoint(c.latitude, c.longitude, geo.projection.affine);
            const label = LABELS[c.name];
            const years = c.meetings.map((m) => m.year).sort((a, b) => a - b);
            return (
              <g
                key={c.id}
                data-city={c.id}
                data-years={years.join(",")}
                data-radii={years.map((_, i) => dotRadius(i + 1).toFixed(1)).join(",")}
              >
                <circle className="trail-map-dot" cx={p.x} cy={p.y} r={dotRadius(years.length)} />
                {label ? (
                  <text
                    className="trail-map-label"
                    data-major={MAJOR.has(c.name) ? "" : undefined}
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
        <div className="trail-map-hits" hidden>
          {cities.map((c) => {
            const p = mapPoint(c.latitude, c.longitude, geo.projection.affine);
            const x = `${((p.x / width) * 100).toFixed(2)}%`;
            const y = `${((p.y / height) * 100).toFixed(2)}%`;
            const years = c.meetings.map((m) => m.year);
            return (
              <div key={c.id} className="trail-map-spot" data-spot={c.id}>
                <button
                  type="button"
                  className="trail-map-hit"
                  style={
                    {
                      left: x,
                      top: y,
                      "--dot": dotWidth(dotRadius(years.length)),
                      zIndex: 100 - years.length,
                    } as CSSProperties
                  }
                  aria-expanded="false"
                  aria-controls={`trail-card-${c.id}`}
                  aria-label={cityButtonName(c.label, years)}
                />
                <div
                  className="trail-map-card"
                  id={`trail-card-${c.id}`}
                  role="group"
                  aria-label={`${c.label}, meetings`}
                  data-x={x}
                  data-y={y}
                  data-flip={p.x > width / 2 ? "" : undefined}
                  hidden
                >
                  <strong>{c.label}</strong>
                  <ul>
                    {[...c.meetings]
                      .sort((a, b) => b.year - a.year || a.season.localeCompare(b.season))
                      .map((m) => {
                        const href = hrefs[`${m.season}-${m.year}`];
                        const text = meetingLabel(m);
                        return (
                          <li key={`${m.season}-${m.year}`} data-year={m.year}>
                            {href ? <a href={href}>{text}</a> : text}
                          </li>
                        );
                      })}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </figure>
  );
}
