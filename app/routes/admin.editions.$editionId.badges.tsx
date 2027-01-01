import { useMemo, useState, type FormEvent } from "react";
import { useRevalidator } from "react-router";
import { encode } from "uqr";
import { Banner } from "capsomer/react/banner";
import { Check, Field, TextField } from "capsomer/react/field";
import { Panel } from "capsomer/react/panel";
import { NativeSelect } from "capsomer/react/select-native";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { AdminPage } from "~/components/admin-page";
import { SheetPreview, SlotPicker } from "~/components/badge-preview";
import { WhoFields, type TypeOption } from "~/components/badge-who-fields";
import type { Route } from "./+types/admin.editions.$editionId.badges";
import { requireRegistrationsEdition } from "~/lib/auth.server";
import { pageTitle } from "~/lib/site-meta";
import { type FacePerson } from "~/lib/badge-face";
import { selectBadges, type BadgeRow, type Who } from "~/lib/badge-select";
import {
  BADGE_SHEETS,
  MAX_OFFSET,
  badgeSheetById,
  cleanOffset,
  perSheet,
  sheetsFor,
} from "~/lib/badge-sheets";
import "~/styles/admin-pages.css";
import "~/styles/badge-tool.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Name Badges"));
}

// The chair's name-badge tool: choose the stock, who to print, where on the first sheet to start and the printer's fine
// adjustment, see the first sheet, then download the PDF (the resource route beside this one) or a test sheet.
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const [rows, settings] = await Promise.all([
    da.badges.list(actor, edition.id),
    da.badges.settings(actor, edition.id),
  ]);
  const counted = new Map<string, TypeOption>();
  for (const row of rows) {
    const known = counted.get(row.categoryId);
    if (known) known.count += 1;
    else counted.set(row.categoryId, { id: row.categoryId, label: row.category, count: 1 });
  }
  return {
    edition,
    rows,
    settings,
    types: [...counted.values()].sort((a, b) => a.label.localeCompare(b.label)),
    origin: new URL(request.url).origin,
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default function Badges({ loaderData }: Route.ComponentProps) {
  const { edition, rows, settings, types, origin } = loaderData;
  const revalidator = useRevalidator();
  const [sheetId, setSheetId] = useState(badgeSheetById(settings.sheet).id);
  const [offsetX, setOffsetX] = useState(String(settings.offsetX));
  const [offsetY, setOffsetY] = useState(String(settings.offsetY));
  const [who, setWho] = useState<Who>("all");
  const [ids, setIds] = useState<string[]>([]);
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [since, setSince] = useState("");
  const [startAt, setStartAt] = useState(1);
  const [blanks, setBlanks] = useState("0");
  const [cutLines, setCutLines] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sheet = badgeSheetById(sheetId);
  const startSlot = Math.min(startAt, perSheet(sheet));
  const offset = { x: cleanOffset(offsetX), y: cleanOffset(offsetY) };
  const blankCount = Math.max(0, Math.min(100, Math.round(Number(blanks)) || 0));
  const chosen = selectBadges(rows, { who, ids, typeIds, since });
  const total = chosen.length + blankCount;
  const sheets = sheetsFor(sheet, total, startSlot);

  // The preview's QR is a stand-in of the real size; the real codes are made when the PDF is.
  const stand = useMemo(
    () =>
      encode(`${origin}/admin/editions/${edition.id}/check-in?code=2345678ABC`, {
        ecc: "M",
        border: 0,
      }).data,
    [origin, edition.id],
  );
  const room = perSheet(sheet) - (startSlot - 1);
  const people = chosen.slice(0, room).map((row: BadgeRow): FacePerson => ({
    firstName: row.firstName,
    lastName: row.lastName,
    badgeName: row.badgeName,
    institution: row.institution,
    category: row.category,
    qr: stand,
  }));
  // Before anyone registers, one sample badge shows what the sheet will look like.
  const sample: FacePerson[] =
    rows.length === 0
      ? [
          {
            firstName: "Sample",
            lastName: "Attendee",
            badgeName: null,
            institution: "Sample University",
            category: "Student",
            qr: stand,
          },
        ]
      : [];
  const blanksShown = Math.max(0, Math.min(room - people.length - sample.length, blankCount));
  const faces = [...sample, ...people, ...Array<null>(blanksShown).fill(null)];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const intent = submitter?.value ?? "badges";
    setBusy(intent);
    setError(null);
    try {
      const response = await fetch(form.action, {
        method: "POST",
        body: new FormData(form, submitter),
      });
      if (!response.ok || !(response.headers.get("Content-Type") ?? "").includes("pdf")) {
        setError(
          response.ok
            ? "Your sign-in may have ended. Reload the page and try again."
            : (await response.text()) || "The PDF could not be made. Try again.",
        );
        return;
      }
      const name = /filename="([^"]+)"/.exec(
        response.headers.get("Content-Disposition") ?? "",
      )?.[1];
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name ?? "name-badges.pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      if (intent === "badges") await revalidator.revalidate();
    } catch {
      setError("The download did not finish. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const printed = rows.filter((row) => row.printedAt !== null).length;

  return (
    <AdminPage
      title="Name Badges"
      edition={edition}
      parent={{ label: "Registrations", href: `/admin/editions/${edition.id}/registrations` }}
    >
      <Text>
        Print at 100 percent (Actual Size), not Fit to Page. Print a test sheet first and hold it
        against a real sheet.
      </Text>
      <form
        method="post"
        action={`/admin/editions/${edition.id}/badges/pdf`}
        onSubmit={(event) => void submit(event)}
        noValidate
        className="badge-layout"
      >
        <Stack gap={5}>
          <Panel title="Sheet and Printer">
            <Stack gap={3}>
              <Field label="Badge Sheet" id="sheet" help={sheet.description}>
                <NativeSelect
                  id="sheet"
                  name="sheet"
                  value={sheetId}
                  onChange={(event) => setSheetId(event.target.value)}
                  options={BADGE_SHEETS.map((option) => ({ value: option.id, label: option.name }))}
                />
              </Field>
              <div className="cap-grid" data-cols="2">
                <TextField
                  id="offsetX"
                  name="offsetX"
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={-MAX_OFFSET}
                  max={MAX_OFFSET}
                  label="Move Right or Left"
                  help="Hundredths of an inch. A minus sign moves left."
                  value={offsetX}
                  onChange={(event) => setOffsetX(event.target.value)}
                />
                <TextField
                  id="offsetY"
                  name="offsetY"
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={-MAX_OFFSET}
                  max={MAX_OFFSET}
                  label="Move Down or Up"
                  help="Hundredths of an inch. A minus sign moves up."
                  value={offsetY}
                  onChange={(event) => setOffsetY(event.target.value)}
                />
              </div>
              <Text size="small" tone="muted">
                Printers differ a little. The sheet and these numbers are remembered for this
                meeting.
              </Text>
            </Stack>
          </Panel>

          <Panel title="Who to Print">
            {rows.length === 0 ? (
              <Text tone="muted">Nobody has registered yet. The sheet shows a sample badge.</Text>
            ) : (
              <>
                <WhoFields
                  rows={rows}
                  types={types}
                  who={who}
                  onWho={setWho}
                  ids={ids}
                  onIds={setIds}
                  typeIds={typeIds}
                  onTypeIds={setTypeIds}
                  since={since}
                  onSince={setSince}
                />
                <Text size="small" tone="muted">
                  {plural(printed, "badge")} of {rows.length} {printed === 1 ? "has" : "have"} been
                  printed.
                </Text>
              </>
            )}
          </Panel>

          <Panel title="Place on the Sheet">
            <Stack gap={3}>
              <Field
                label="First Empty Insert"
                id="startSlot"
                help="For a sheet already partly used, choose the first insert still on it."
              >
                <SlotPicker sheet={sheet} value={startSlot} onChange={setStartAt} count={total} />
              </Field>
              <input type="hidden" name="startSlot" value={startSlot} />
              <TextField
                id="blanks"
                name="blanks"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                label="Extra Blank Badges"
                help="Badges with the meeting's name and no person, for writing on at the door."
                value={blanks}
                onChange={(event) => setBlanks(event.target.value)}
              />
              <Check
                name="cutLines"
                label="Show Cut Lines"
                checked={cutLines}
                onChange={(event) => setCutLines(event.target.checked)}
              />
            </Stack>
          </Panel>
        </Stack>

        <Stack gap={4} className="badge-aside">
          <Panel title="First Sheet">
            <Stack gap={3}>
              <SheetPreview
                meeting={edition.name}
                sheet={sheet}
                offset={offset}
                startSlot={startSlot}
                faces={faces}
                cutLines={cutLines}
              />
              <Text size="small" tone="muted">
                The code on each printed badge opens that person at the check-in desk. The preview
                shows a sample.
              </Text>
            </Stack>
          </Panel>
          <p role="status" aria-live="polite" className="cap-meta">
            <strong>{plural(total, "badge")}</strong> on {plural(sheets, "sheet")}.
          </p>
          {error ? (
            <Banner tone="warn" title="Not Downloaded">
              {error}
            </Banner>
          ) : null}
          <div className="cap-cluster">
            <button
              type="submit"
              name="intent"
              value="badges"
              disabled={busy !== null || total === 0}
              className="cap-btn"
              data-variant="primary"
            >
              {busy === "badges" ? "Making the PDF…" : "Download Badges"}
            </button>
            <button
              type="submit"
              name="intent"
              value="test"
              disabled={busy !== null}
              className="cap-btn"
            >
              {busy === "test" ? "Making the PDF…" : "Print a Test Sheet"}
            </button>
          </div>
        </Stack>
      </form>
    </AdminPage>
  );
}
