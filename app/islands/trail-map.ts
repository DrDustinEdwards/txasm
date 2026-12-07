// The Trail map's island (devkit's startIslands, app/site.ts): on /trail, which sends no React, it makes the map
// components/trail-map.tsx renders interactive. A city's card (its meetings, each a link) opens on hover, focus or
// tap, and a Play button redraws the map year by year. Each city group carries its years (data-years, oldest first)
// and the dot radius for 1, 2, 3 ... meetings (data-radii), so the only thing worked out here is which years have
// passed. Without scripts the finished map stays as drawn.
const STEP_MS = 250;
const SVG_WIDTH = 1100;
const SVG_HEIGHT = 920;

export default function trailMap(figure: Element) {
  const svg = figure.querySelector("svg")!;
  const cities = [...figure.querySelectorAll<SVGGElement>("g[data-city]")].map((g) => ({
    g,
    id: g.dataset.city!,
    dot: g.querySelector("circle")!,
    years: (g.dataset.years ?? "").split(",").map(Number),
    radii: (g.dataset.radii ?? "").split(",").map(Number),
    all: g.querySelector("circle")!.getAttribute("r")!,
    card: figure.querySelector<HTMLElement>(`[data-card="${g.dataset.city}"]`)!,
    x: Number(g.dataset.x),
    y: Number(g.dataset.y),
  }));
  const years = cities.flatMap((c) => c.years);
  const first = Math.min(...years);
  const last = Math.max(...years);
  let playing = false;
  let open: (typeof cities)[number] | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let shownAt = 0;

  function close() {
    if (open) open.card.hidden = true;
    open = undefined;
  }

  // Put the card beside its dot, in the figure's own coordinates (the svg scales, the card does not).
  function show(c: (typeof cities)[number]) {
    clearTimeout(closeTimer);
    if (playing) return;
    if (open && open !== c) open.card.hidden = true;
    open = c;
    shownAt = Date.now();
    c.card.hidden = false;
    const box = svg.getBoundingClientRect();
    const host = figure.getBoundingClientRect();
    const px = box.left - host.left + (c.x / SVG_WIDTH) * box.width;
    const py = box.top - host.top + (c.y / SVG_HEIGHT) * box.height;
    const flip = px > host.width / 2;
    c.card.style.left = flip ? "" : `${px + 14}px`;
    c.card.style.right = flip ? `${host.width - px + 14}px` : "";
    c.card.style.top = `${Math.max(0, py - 20)}px`;
  }

  const later = () => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(close, 250);
  };
  for (const c of cities) {
    c.dot.addEventListener("pointerenter", () => show(c));
    c.dot.addEventListener("pointerleave", later);
    c.dot.addEventListener("focus", () => show(c));
    // A tap fires pointerenter (which opens the card) and then click, so a click straight after opening keeps it.
    c.dot.addEventListener("click", () =>
      open === c && Date.now() - shownAt > 400 ? close() : show(c),
    );
    c.card.addEventListener("pointerenter", () => clearTimeout(closeTimer));
    c.card.addEventListener("pointerleave", later);
    c.card.addEventListener("focusout", later);
    c.card.addEventListener("focusin", () => clearTimeout(closeTimer));
  }
  figure.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key === "Escape") close();
  });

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
  const label = () => (button.textContent = playing ? "Pause" : `Play ${first} to now`);

  function draw(upTo: number | null) {
    readout.textContent = upTo === null ? "" : String(upTo);
    for (const c of cities) {
      const seen = upTo === null ? c.years.length : c.years.filter((y) => y <= upTo).length;
      c.g.style.display = seen === 0 ? "none" : "";
      c.dot.setAttribute("r", seen ? String(c.radii[seen - 1]) : c.all);
    }
  }

  function step(year: number) {
    draw(year);
    if (year >= last) {
      stop();
      return;
    }
    timer = setTimeout(() => step(year + 1), STEP_MS);
  }

  function stop() {
    clearTimeout(timer);
    playing = false;
    draw(null);
    label();
  }

  button.addEventListener("click", () => {
    if (playing) return stop();
    close();
    playing = true;
    label();
    step(first);
  });
  label();
}
