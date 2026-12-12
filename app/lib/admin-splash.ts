import {
  normalPath,
  shouldShowRouteSplash,
  type SplashNavigation,
} from "capsomer/behavior/route-splash";

// When the admin shows Capsomer's route splash (the loading screen Foxhound's app shell uses) in place of the page:
// during a plain navigation to another admin page that has been loading for SPLASH_AFTER_MS. Capsomer's rule already
// leaves out the reload after a form post; a move within the same page (a list's filter, sort or page number) keeps the
// page, since the list shows its own pending state (components/admin-list.tsx). The wait keeps a fast page from
// flashing the splash.

export const SPLASH_AFTER_MS = 300;

export function adminSplashWanted(navigation: SplashNavigation, currentPathname: string): boolean {
  const here = normalPath(currentPathname);
  return shouldShowRouteSplash(navigation, (to) => to.startsWith("/admin") && to !== here);
}
