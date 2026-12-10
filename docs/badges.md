# Name badges

The badge tool is at **Registrations, then Name Badges** (`/admin/editions/:id/badges`). It prints on sheets of badge inserts at true size. The PDF comes from `POST /admin/editions/:id/badges/pdf`. Both are for the people who run a meeting's registrations (`runsRegistrations`: admins, that meeting's chairs, and officers given Registrations).

## What it offers

- **Sheet.** Avery 5390 (the default; 3-1/2 in x 2-7/32 in, eight to a sheet) or Avery 5392 (4 in x 3 in, six to a sheet). The meeting remembers its choice.
- **Fine adjustment.** Hundredths of an inch across and down, up to 0.50 in either way, remembered per meeting (`edition_badge_setting`). It is saved whenever a PDF or test sheet is downloaded.
- **Who.** Everyone; only those not yet printed (`registration.badge_printed_at`, set when a badge download is made, never by a test sheet or a failed render); chosen people (the way to print one again); registration types; or people registered on or after a day (start of that day, Central Time).
- **Where to start.** A diagram of the sheet: pick the first empty insert to finish a partly used sheet. Later sheets start at insert 1.
- **Extra blank badges.** Up to 100, with the meeting name and logo and a line to write on.
- **Show Cut Lines.** Dashed outlines on the perforations, for a run on plain paper. Off by default: nothing prints on the perforation lines.
- **Print a Test Sheet.** One page that outlines and numbers every insert. Hold it against a real sheet in front of a light.
- A live count of badges and sheets, and a preview of the first sheet drawn from the same boxes the PDF uses.

At most 100 sheets a PDF; a larger meeting prints in parts (Registered Since and Not Yet Printed help).

## The badge

Navy `#002868` first name, the largest thing on the badge (conference-badge guidance: a name must be readable at arm's length, and people address each other by first name), then the surname, the institution (two lines, then an ellipsis), the registration type as a small navy label, the TXASM logo and the meeting's name small over a rule, and the registration's check-in QR (the same code and address as the ticket on My Registrations). A badge name the person gave is one large line instead, shrinking in steps and wrapping to two lines. Red appears only in the logo and a short accent under the header. Everything stays at least 0.125 in inside the insert (`SAFE_MARGIN`).

The QR code writes to the database only if a registration has no check-in code yet: it is made then, once, exactly as the ticket page makes it, and is the same code the person's ticket shows. A registration that has a code is not written. Listing, previewing and the test sheet write nothing.

Type is Source Serif 4 (name) and Inter (the rest), from `public/fonts`, which are Latin subsets. Names in other scripts print in whatever the renderer's fallback fonts cover (checked here with Chinese, Cyrillic and Arabic); confirm on a real test print.

## Geometry and where it comes from

Read on 2026-12-10 from Avery's own downloadable templates (public files on Avery's template service), never from the marketed size:

| Stock      | Template files                    | Insert (w x h)                        | Columns x rows | Left    | Top       | Gap  |
| ---------- | --------------------------------- | ------------------------------------- | -------------- | ------- | --------- | ---- |
| Avery 5390 | `U-0119-01.pdf`, `U-0119-01.docx` | 3.5 in x 2.21875 in (252 x 159.75 pt) | 2 x 4          | 0.75 in | 1.0625 in | none |
| Avery 5392 | `U-0114-01.pdf`, `U-0114-01.docx` | 4 in x 3 in (288 x 216 pt)            | 2 x 3          | 0.25 in | 1 in      | none |

Base address: `https://s3.amazonaws.com/avery.dpp.projects.s3uspdownloadables/US_en/Downloadables/` then `pdf/<file>` or `docx/<file>`.

- **PDF** (author Avery, producer Avery Products Corp.): 5390's eight outlines are 252 x 159.75 pt at x = 54 and 306, y = 76.5, 236.25, 396 and 555.75. 5392's six are 288 x 216 pt at x = 18 and 306, y = 72, 288 and 504.
- **Word**: 5390 rows are exactly 3195 twips (159.75 pt), columns 5040 (252 pt), page margin top 1530 (76.5 pt), left 1205.2 less the cell padding 115.2 = 1090 twips (54.5 pt). 5392 rows 4320, columns 5760, top 1440, left 485.2 less 115.2 = 370 (18.5 pt). Word agrees with the PDF to half a point; the PDF's outlines are used.
- **Correction to the marketed size.** Avery 5390 is sold as 2-1/4 in tall, but the sheet is cut at 2-7/32 in (2.21875 in). Four rows are 8.875 in, leaving **1.0625 in** above and below, not 1 in. Across, 2 x 3.5 in = 7 in leaves 0.75 in each side (confirmed). 5392: 3 x 3 in = 9 in leaves 1 in above and below; 2 x 4 in = 8 in leaves 0.25 in each side.
- **A source that disagrees.** LibreOffice's label list has 5390 at a 2.1667 in pitch starting 1.1667 in down (older data for the 5383 kit). It is not Avery's file for this stock and is not used. Printing a test sheet on the real stock is the final check.
- Avery 74459 is sold as a 3 x 4 in, six-up stock like 5392, but its template was not read, so it is not listed.

To add a stock, read the maker's template the same way and add one entry to `BADGE_SHEETS` (`app/lib/badge-sheets.ts`); add its outlines to `tests/badge-sheets.test.ts`.

## True-size printing

The page is exactly US Letter: `@page { size: letter; margin: 0 }`, every length in inches, each insert placed by absolute position on a `8.5in x 11in` sheet. The PDF is rendered by Browser Rendering with `preferCSSPageSize: true, scale: 1, margin: 0, displayHeaderFooter: false, printBackground: true, format: "Letter"` (`TRUE_SIZE_PDF_OPTIONS`). There is no Paged.js on this page; it carries the render's done mark from the start. Print the PDF at 100 percent (Actual Size), not Fit to Page.

Proof: `tests/badge-sheets.test.ts` checks the slot positions against Avery's PDF outlines and the CSS values. A PDF rendered with Playwright's Chromium and measured with PyMuPDF puts each test-sheet outline on Avery's rectangle to within 0.01 pt, on a 612 x 792 pt page.
