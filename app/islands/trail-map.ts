// The Trail map's island (devkit's startIslands, app/site.ts): on /trail, which sends no React, it makes the map
// components/trail-map.tsx renders interactive. Each city has a real button over its dot (hidden until now, so
// without scripts nothing is a dead control) that opens the city's card, which follows it in the DOM. The card opens
// on a click, Enter or Space (focus moves to its first link, so Tab walks the links) and on a mouse hover (focus
// stays put). It stays open while the pointer is over the button or the card and closes on Escape from anywhere, a
// click elsewhere, or focus leaving the pair (WCAG 1.4.13: dismissible, hoverable, persistent). Escape returns focus
// to the button when focus was inside the card. A Play button redraws the map year by year, from what each city
// carries: its years (data-years) and the dot radius for each count (data-radii). With reduced motion it steps a
// decade at a time and more slowly instead.
import { cityButtonName, clusterHits, dotWidth } from "~/lib/trail";

// Each dot's button is the dot's own size, smaller dots above larger ones, so neighbors that touch each keep a target.
// Only dots whose centers are closer than half a minimum target (12 px), where one would hide most of the other, share
// one button whose card lists both cities (the list of branch meetings below the map names each city on its own).
// The groups are made again when the map changes size.
const MERGE_PX = 12;
const STEP_MS = 250;
const STEP_MS_REDUCED = 1200;
const YEARS_PER_STEP_REDUCED = 10;
const HOVER_CLOSE_MS = 300;

// Fresh copies of a card's own content. Nodes, not an HTML string: the page's script policy shows a string as text.
const copies = (nodes: Node[]): Node[] => nodes.map((node) => node.cloneNode(true));

export default function trailMap(figure: Element) {
  const hits = figure.querySelector<HTMLElement>(".trail-map-hits");
  const cities = [...figure.querySelectorAll<SVGGElement>("g[data-city]")].flatMap((g) => {
    const id = g.dataset.city!;
    const spot = figure.querySelector<HTMLElement>(`[data-spot="${CSS.escape(id)}"]`);
    const button = spot?.querySelector<HTMLButtonElement>(".trail-map-hit");
    const card = spot?.querySelector<HTMLElement>(".trail-map-card");
    const dot = g.querySelector("circle");
    if (!spot || !button || !card || !dot) return [];
    return [
      {
        g,
        spot,
        button,
        card,
        dot,
        years: (g.dataset.years ?? "").split(",").map(Number),
        radii: (g.dataset.radii ?? "").split(",").map(Number),
        all: dot.getAttribute("r")!,
        name: card.querySelector("strong")?.textContent ?? "",
        own: copies([...card.childNodes]),
        label: button.getAttribute("aria-label")!,
      },
    ];
  });
  if (!hits || cities.length === 0) return;
  type City = (typeof cities)[number];
  const years = cities.flatMap((c) => c.years);
  const first = Math.min(...years);
  const last = Math.max(...years);
  let playing = false;
  let open: City | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  const over = new Set<City>();

  function close(returnFocus = false) {
    clearTimeout(closeTimer);
    const c = open;
    if (!c) return;
    const inside = c.card.contains(document.activeElement);
    c.card.hidden = true;
    c.button.setAttribute("aria-expanded", "false");
    open = undefined;
    if (returnFocus && (inside || document.activeElement === c.button)) c.button.focus();
  }

  // The card sits beside its dot, in the map's own percentages (the svg scales, the card does not).
  function show(c: City, focus: boolean) {
    clearTimeout(closeTimer);
    if (playing) return;
    if (open && open !== c) close();
    open = c;
    const { card } = c;
    card.hidden = false;
    c.button.setAttribute("aria-expanded", "true");
    const x = card.dataset.x!;
    // Clear of the dot's edge, however large the dot is drawn.
    const gap = `max(12px, ${c.button.style.getPropertyValue("--dot") || "0px"} / 2) + 6px`;
    const y = card.dataset.y!;
    if (card.dataset.flip !== undefined) {
      card.style.left = "";
      card.style.right = `calc(100% - ${x} + ${gap})`;
    } else {
      card.style.right = "";
      card.style.left = `calc(${x} + ${gap})`;
    }
    card.style.top = `max(0px, calc(${y} - 20px))`;
    if (focus) (card.querySelector<HTMLElement>("a") ?? card).focus({ preventScroll: true });
  }

  // One button for dots that would overlap: the city with the most meetings keeps its button, named for all of its
  // cities, and its card lists each city's meetings. Positions come from the percentages the server set, in the stage's size.
  const stage = figure.querySelector<HTMLElement>(".trail-map-stage")!;
  function regroup() {
    close();
    const { width, height } = stage.getBoundingClientRect();
    const pos = (c: City) => ({
      id: c.g.dataset.city!,
      x: (parseFloat(c.button.style.left) / 100) * width,
      y: (parseFloat(c.button.style.top) / 100) * height,
      weight: c.years.length,
    });
    const groups = clusterHits(cities.map(pos), MERGE_PX);
    const byId = new Map(cities.map((c) => [c.g.dataset.city!, c]));
    for (const c of cities) {
      c.button.hidden = !groups.has(c.g.dataset.city!);
      c.card.replaceChildren(...copies(c.own));
      c.button.setAttribute("aria-label", c.label);
    }
    for (const [id, others] of groups) {
      if (others.length === 0) continue;
      const lead = byId.get(id)!;
      const members = others.map((o) => byId.get(o)!);
      const all = [lead, ...members];
      for (const m of members) for (const node of copies(m.own)) lead.card.appendChild(node);
      const names = all.map((m) => m.name);
      const joined = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
      lead.card.setAttribute("aria-label", `${joined}, meetings`);
      lead.button.setAttribute(
        "aria-label",
        cityButtonName(
          joined,
          all.flatMap((m) => m.years),
        ),
      );
    }
  }

  const later = (c: City) => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (open === c && !over.has(c) && !c.spot.contains(document.activeElement)) close();
    }, HOVER_CLOSE_MS);
  };

  for (const c of cities) {
    c.card.tabIndex = -1;
    c.button.addEventListener("click", () => (open === c ? close() : show(c, true)));
    // Hover opens by mouse only: a tap fires a pointer enter too, and its click then decides.
    c.button.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse") return;
      over.add(c);
      if (open !== c) show(c, false);
    });
    c.card.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse") return;
      over.add(c);
      clearTimeout(closeTimer);
    });
    for (const el of [c.button, c.card]) {
      el.addEventListener("pointerleave", (e) => {
        if (e.pointerType !== "mouse") return;
        over.delete(c);
        later(c);
      });
    }
    c.spot.addEventListener("focusout", (e) => {
      const to = e.relatedTarget as Node | null;
      if (open === c && !(to && c.spot.contains(to))) later(c);
    });
  }
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !open) return;
    over.clear();
    close(true);
  });
  document.addEventListener("pointerdown", (event) => {
    if (open && !open.spot.contains(event.target as Node)) close();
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
      c.spot.hidden = seen === 0;
      c.g.style.display = seen === 0 ? "none" : "";
      const r = seen ? String(c.radii[seen - 1]) : c.all;
      c.dot.setAttribute("r", r);
      c.button.style.setProperty("--dot", dotWidth(Number(r)));
    }
  }

  function step(year: number, by: number, every: number) {
    draw(year);
    if (year >= last) {
      stop();
      return;
    }
    timer = setTimeout(() => step(Math.min(last, year + by), by, every), every);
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
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    step(first, reduced ? YEARS_PER_STEP_REDUCED : 1, reduced ? STEP_MS_REDUCED : STEP_MS);
  });
  label();
  hits.hidden = false;
  regroup();
  new ResizeObserver(regroup).observe(stage);
}
