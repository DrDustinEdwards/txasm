// Chrome 158 has the focusgroup property but reads only a bare behavior token in the attribute ("toolbar"). Capsomer's
// toolbar (capsomer/behavior/toolbar, version 0.167.0) sets `focusgroup="toolbar wrap"` wherever it finds the property, and Chrome
// logs "focusgroup requires a recognized behavior token" for it on every rich-text box. The fix belongs in Capsomer:
// write the bare token (`focusgroup="toolbar"`, which then does not wrap at the ends) or keep its own arrow-key code
// until the browser reads the modifiers. Until then this hides the property before Capsomer looks for it, so its own
// arrow keys (the same on every browser) do the work and nothing is logged. Remove this file when Capsomer is fixed.
// Imported first in root.tsx: Capsomer reads the property once, when its toolbar module loads, and the route modules (root
// first) load before entry.client.tsx runs.
const proto = typeof HTMLElement === "undefined" ? undefined : HTMLElement.prototype;
if (proto && "focusGroup" in proto) {
  Reflect.deleteProperty(proto, "focusGroup");
}
