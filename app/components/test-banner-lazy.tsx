import { lazy, Suspense } from "react";

// The banner's code (Capsomer's Banner and its icon) loads only on a test meeting's pages, so no other page pays for it
// in the layouts' shared chunk (devkit-route-weight).
const Banner = lazy(() => import("./test-banner").then((m) => ({ default: m.TestBanner })));

export function LazyTestBanner() {
  return (
    <Suspense fallback={null}>
      <Banner />
    </Suspense>
  );
}
