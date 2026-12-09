// The QR code of a registration: the address of the desk's check-in page with the registration's code, drawn on the
// server as the module grid Capsomer's Qr turns into an SVG, so the page sends no script for it. A phone's own camera
// opens the address (the desk page then shows who it is and asks for one tap); the desk page's scanner reads the code.
import { encode } from "uqr";

export interface CheckInQr {
  code: string;
  url: string;
  modules: boolean[][];
}

export function checkInQr(origin: string, editionId: string, code: string): CheckInQr {
  const url = `${origin}/admin/editions/${editionId}/check-in?code=${code}`;
  return { code, url, modules: encode(url, { ecc: "M", border: 0 }).data };
}
