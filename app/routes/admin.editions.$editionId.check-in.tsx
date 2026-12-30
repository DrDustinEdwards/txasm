import { boughtLine } from "~/lib/registration-lines";
import { useEffect, useRef, useState } from "react";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Panel } from "capsomer/react/panel";
import { StatTile, StatTiles } from "capsomer/react/stat-tile";
import "capsomer/stat-tile.css";
import "~/styles/admin-home.css";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, routerRenderLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { TextField } from "capsomer/react/field";
import { Form, useActionData, useFetcher } from "react-router";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formatDate } from "capsomer/behavior/time";
import { AdminPage } from "~/components/admin-page";
import { CodeScanner } from "~/components/code-scanner";
import type { Route } from "./+types/admin.editions.$editionId.check-in";
import { pageTitle } from "~/lib/site-meta";
import { requireRegistrations, requireRegistrationsEdition } from "~/lib/auth.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { NotFoundError, getDataAccess } from "~/lib/data-access";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { readForm } from "@dustinedwards/site-runtime/body";
import { DATE_TIME, joinMeta } from "~/lib/format";
import { RowAction } from "~/components/confirm-form";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Check-In"));
}

/** The desk's tally: who is in, who is registered and active, and who has not arrived yet. */
async function checkInCounts(
  da: ReturnType<typeof getDataAccess>,
  actor: Parameters<ReturnType<typeof getDataAccess>["checkIn"]["counts"]>[0],
  editionId: string,
) {
  const { here, active } = await da.checkIn.counts(actor, editionId);
  return { here, active, waiting: Math.max(active - here, 0) };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const code = (url.searchParams.get("code") ?? "").trim().slice(0, 200);
  const opened = code
    ? await da.checkIn.byCode(actor, edition.id, code).catch((error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      })
    : null;
  return {
    edition,
    q,
    code,
    opened,
    results: q ? await da.checkIn.search(actor, edition.id, q) : [],
    counts: await checkInCounts(da, actor, edition.id),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "scan") {
      // The desk scanned a code: the person is checked in at once, and an earlier arrival is told, not repeated.
      const code = String(form.get("code") ?? "");
      let row = await da.checkIn.byCode(actor, params.editionId, code);
      if (row.status !== "canceled" && !row.checkedInAt) {
        if (await da.registrations.checkIn(actor, params.editionId, row.id, true)) {
          return { scan: { name: row.name, result: "in" as const, owing: row.balanceCents > 0 } };
        }
        // Another desk's scan, or a cancellation, landed first: the answer is what is true now.
        row = await da.checkIn.byCode(actor, params.editionId, code);
      }
      if (row.status === "canceled")
        return { scan: { name: row.name, result: "canceled" as const } };
      if (row.checkedInAt) {
        return { scan: { name: row.name, result: "already" as const, at: row.checkedInAt } };
      }
      return {
        scan: { name: row.name, result: "in" as const, owing: row.balanceCents > 0 },
      };
    }
    const id = String(form.get("registrationId") ?? "");
    if (intent === "checkin" || intent === "checkout") {
      await da.registrations.checkIn(actor, params.editionId, id, intent === "checkin");
      return { ok: intent === "checkin" ? "Checked in." : "Check-in undone." };
    }
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { scan: { name: "", result: "unknown" as const } };
    }
    return formError(error);
  }
  return { error: "Unknown action." };
}

type Person = Route.ComponentProps["loaderData"]["results"][number];

/** One registered person at the desk: who they are, what they bought, what is outstanding, and the one button. */
function PersonRow({ person, lead = false }: { person: Person; lead?: boolean }) {
  const canceled = person.status === "canceled";
  return (
    <li className="desk-person">
      <div className="desk-person-who">
        <strong>{person.name}</strong>
        <Text as="span" size="small" tone="muted">
          {joinMeta([
            person.badgeName ? `Badge: ${person.badgeName}` : null,
            person.institution,
            person.email,
          ])}
        </Text>
        <Text as="span" size="small">
          {boughtLine(person)}
        </Text>
        <span className="cap-cluster" data-gap="2">
          {canceled ? <Pill tone="muted">Canceled</Pill> : null}
          {!canceled && person.balanceCents > 0 ? (
            <Pill tone="warn">Payment Outstanding</Pill>
          ) : null}
          {person.checkedInAt ? (
            <Pill tone="ok">Checked In {formatDate(person.checkedInAt, DATE_TIME)}</Pill>
          ) : null}
        </span>
      </div>
      {canceled ? null : (
        <div className="desk-person-act">
          <RowAction
            intent={person.checkedInAt ? "checkout" : "checkin"}
            fields={{ registrationId: person.id }}
            variant={person.checkedInAt ? "default" : lead ? "primary" : "default"}
          >
            {person.checkedInAt ? "Undo Check-In" : "Check In"}
            <span className="cap-sr-only"> {person.name}</span>
          </RowAction>
        </div>
      )}
    </li>
  );
}

export default function EditionCheckIn({ loaderData }: Route.ComponentProps) {
  const { edition, q, code, opened, results, counts } = loaderData;
  const posted = useActionData<typeof action>();
  const scanner = useFetcher<typeof action>();
  const typed = useFetcher<typeof action>();
  // A scan that was refused (a canceled registration, a form too long) answers with a message, not a result: shown too.
  // Only the latest answer counts, so an old refusal does not outlive a later scan.
  const answers = [posted, scanner.data, typed.data];
  const [seen, setSeen] = useState({ answers, latest: posted });
  const changed = answers.find((answer, i) => answer !== seen.answers[i]);
  if (changed) setSeen({ answers, latest: changed });
  const status = useActionStatus(seen.latest && "scan" in seen.latest ? posted : seen.latest);
  const scan = scanner.data && "scan" in scanner.data ? scanner.data.scan : null;
  const typedScan = typed.data && "scan" in typed.data ? typed.data.scan : null;
  const shown = typedScan ?? scan;
  const announce = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (shown) announce.current?.focus();
  }, [shown]);
  const base = `/admin/editions/${edition.id}`;
  return (
    <AdminPage
      title="Check-In"
      edition={edition}
      parent={{ label: "Registrations", href: `${base}/registrations` }}
      actions={
        <>
          <ButtonLink to={`${base}/registrations/new`}>Add a Walk-In</ButtonLink>
          <ButtonLink to={`${base}/registrations`}>All Registrations</ButtonLink>
        </>
      }
    >
      <FormStatus status={status} />
      <StatTiles label="Check-in progress" layout="balanced">
        <StatTile
          href={`${base}/registrations?show=arrived`}
          renderLink={routerRenderLink}
          label="Checked In"
          figure={counts.here}
          detail={`of ${counts.active}`}
          tone={counts.active > 0 && counts.here === counts.active ? "ok" : undefined}
        />
        <StatTile
          href={`${base}/registrations?show=arriving`}
          renderLink={routerRenderLink}
          label="Not Here Yet"
          figure={counts.waiting}
        />
      </StatTiles>

      <div role="status" aria-live="polite">
        {shown ? (
          <Banner
            tone={shown.result === "in" ? "ok" : shown.result === "already" ? "info" : "warn"}
          >
            <span ref={announce} tabIndex={-1}>
              {shown.result === "in"
                ? `${shown.name} is checked in.${shown.owing ? " Payment outstanding." : ""}`
                : shown.result === "already"
                  ? `${shown.name} was already checked in ${formatDate(shown.at, DATE_TIME)}.`
                  : shown.result === "canceled"
                    ? `${shown.name} canceled this registration.`
                    : "No registration has that code."}
            </span>
          </Banner>
        ) : null}
      </div>

      {opened ? (
        <Panel title="Scanned Code" level={2}>
          <ul className="desk-people">
            <PersonRow person={opened} lead />
          </ul>
        </Panel>
      ) : code ? (
        <Banner tone="warn">No registration for this meeting has that code.</Banner>
      ) : null}

      <Panel title="Find a Person" level={2}>
        <Stack gap={4}>
          <Form method="get" className="desk-find" role="search">
            <TextField
              id="q"
              name="q"
              type="search"
              label="Name, Email, or Badge Name"
              defaultValue={q}
              autoComplete="off"
              enterKeyHint="search"
            />
            <button type="submit" className="cap-btn">
              Find
            </button>
          </Form>
          {q && results.length === 0 ? (
            <Empty
              kind="no-match"
              title={
                q.length < 2
                  ? "Type at least two characters of a name, email, or badge name."
                  : "No registration matches. Check the spelling, or try the email."
              }
              action={<ButtonLink to={`${base}/registrations`}>See Every Registration</ButtonLink>}
            />
          ) : null}
          {results.length > 0 ? (
            <ul className="desk-people" aria-label="Registrations found">
              {results.map((person) => (
                <PersonRow key={person.id} person={person} lead={results.length === 1} />
              ))}
            </ul>
          ) : null}
        </Stack>
      </Panel>

      <Panel title="Scan a Ticket" level={2}>
        <Stack gap={4}>
          <CodeScanner
            onCode={(text) =>
              void scanner.submit({ intent: "scan", code: text }, { method: "post" })
            }
          />
          <typed.Form method="post" className="desk-find">
            <input type="hidden" name="intent" value="scan" />
            <TextField
              id="typed-code"
              name="code"
              label="Check-In Code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <button type="submit" className="cap-btn">
              Check In
            </button>
          </typed.Form>
        </Stack>
      </Panel>
    </AdminPage>
  );
}
