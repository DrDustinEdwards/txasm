// The Trail map's island (devkit's startIslands, app/site.ts): on /trail, which sends no React, it adds a Play button
// to the map components/trail-map.tsx renders and redraws it year by year. Each city group carries its years
// (data-years, oldest first) and the dot radius for 1, 2, 3 ... meetings (data-radii), so nothing is computed here
// but which years have passed. Without scripts the finished map stays as drawn.
const STEP_MS = 250;

export default function trailMap(figure: Element) {
  const cities = [...figure.querySelectorAll<SVGGElement>("g[data-city]")].map((g) => ({
    g,
    dot: g.querySelector("circle")!,
    title: g.querySelector("circle > title")!,
    years: (g.dataset.years ?? "").split(",").map(Number),
    radii: (g.dataset.radii ?? "").split(",").map(Number),
    all: g.querySelector("circle")!.getAttribute("r")!,
  }));
  const years = cities.flatMap((c) => c.years);
  const first = Math.min(...years);
  const last = Math.max(...years);

  const controls = figure.querySelector(".trail-map-controls")!;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cap-btn";
  button.dataset.size = "sm";
  const readout = document.createElement("output");
  readout.className = "trail-map-year";
  readout.setAttribute("aria-hidden", "true");
  controls.appendChild(button);
  controls.appendChild(readout);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const label = (playing: boolean) =>
    (button.textContent = playing ? "Pause" : `Play ${first} to now`);

  function draw(upTo: number | null) {
    readout.textContent = upTo === null ? "" : String(upTo);
    for (const c of cities) {
      const seen = upTo === null ? c.years : c.years.filter((y) => y <= upTo);
      c.g.style.display = seen.length === 0 ? "none" : "";
      c.dot.setAttribute("r", seen.length ? String(c.radii[seen.length - 1]) : c.all);
      c.title.textContent = `${c.g.dataset.city}: ${[...seen].reverse().join(", ")}`;
    }
  }

  function step(year: number) {
    draw(year);
    if (year >= last) {
      timer = undefined;
      draw(null);
      label(false);
      return;
    }
    timer = setTimeout(() => step(year + 1), STEP_MS);
  }

  button.addEventListener("click", () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      label(false);
      return;
    }
    label(true);
    step(first);
  });
  label(false);
}
