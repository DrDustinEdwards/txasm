import { useEffect, useRef } from "react";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Form, useActionData, useFetcher, useNavigation } from "react-router";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formatDate } from "capsomer/behavior/time";
import { AdminPage } from "~/components/admin-page";
import { CodeScanner } from "~/components/code-scanner";
import type { Route } from "./+types/admin.editions.$editionId.check-in";
import { pageTitle } from "~/lib/site-meta";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { NotFoundError, getDataAccess } from "~/lib/data-access";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { readForm } from "@dustinedwards/site-runtime/body";
import { DATE_TIME } from "~/lib/format";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Check-in"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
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
    counts: await da.checkIn.counts(actor, edition.id),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "scan") {
      // The desk scanned a code: the person is checked in at once, and an earlier arrival is told, not repeated.
      const row = await da.checkIn.byCode(actor, params.editionId, String(form.get("code") ?? ""));
      if (row.status === "canceled")
        return { scan: { name: row.name, result: "canceled" as const } };
      if (row.checkedInAt) {
        return { scan: { name: row.name, result: "already" as const, at: row.checkedInAt } };
      }
      await da.registrations.checkIn(actor, row.id, true);
      return {
        scan: { name: row.name, result: "in" as const, owing: row.paymentStatus === "unpaid" },
      };
    }
    const id = String(form.get("registrationId") ?? "");
    if (intent === "arrive" || intent === "undo") {
      await da.registrations.checkIn(actor, id, intent === "arrive");
      return { ok: intent === "arrive" ? "Checked in." : "Check-in undone." };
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

function PersonRow({ person }: { person: Person }) {
  const busy = useNavigation().state === "submitting";
  const canceled = person.status === "canceled";
  return (
    <li className="row-pad">
      <div className="cap-spread">
        <Stack gap={1}>
          <strong>{person.name}</strong>
          <Text as="span" size="small" tone="muted">
            {[
              person.badgeName ? `Badge: ${person.badgeName}` : null,
              person.institution,
              person.email,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <Text as="span" size="small">
            {[
              person.categoryLabel,
              ...person.items.map((item) => `${item.quantity} × ${item.label}`),
            ].join(", ")}
          </Text>
        </Stack>
        <span className="cap-cluster" data-justify="end">
          {canceled ? <Pill tone="muted">Canceled</Pill> : null}
          {!canceled && person.paymentStatus === "unpaid" ? (
            <Pill tone="warn">Payment outstanding</Pill>
          ) : null}
          {person.checkedInAt ? (
            <Pill tone="ok">Checked in {formatDate(person.checkedInAt, DATE_TIME)}</Pill>
          ) : null}
          {canceled ? null : (
            <Form method="post">
              <input type="hidden" name="registrationId" value={person.id} />
              <button
                type="submit"
                name="intent"
                value={person.checkedInAt ? "undo" : "arrive"}
                disabled={busy}
                className="cap-btn"
                data-variant={person.checkedInAt ? "link" : "primary"}
                data-size="sm"
              >
                {person.checkedInAt ? "Undo check-in" : "Check in"}
                <span className="cap-sr-only"> {person.name}</span>
              </button>
            </Form>
          )}
        </span>
      </div>
    </li>
  );
}

export default function EditionCheckIn({ loaderData }: Route.ComponentProps) {
  const { edition, q, code, opened, results, counts } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const scanner = useFetcher<typeof action>();
  const typed = useFetcher<typeof action>();
  const scan = scanner.data && "scan" in scanner.data ? scanner.data.scan : null;
  const typedScan = typed.data && "scan" in typed.data ? typed.data.scan : null;
  const shown = typedScan ?? scan;
  const announce = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (shown) announce.current?.focus();
  }, [shown]);
  const base = `/admin/editions/${edition.id}`;
  return (
    <AdminPage
      title="Check-in"
      edition={edition}
      parent={{ label: "Registrations", href: `${base}/registrations` }}
    >
      <FormStatus status={status} />
      <Text size="small" tone="muted">
        {counts.here} of {counts.active} registered people have checked in.{" "}
        <Link to={`${base}/registrations`}>See every registration</Link>
      </Text>

      <div role="status" aria-live="polite">
        {shown ? (
          <Banner
            tone={shown.result === "in" ? "ok" : shown.result === "already" ? "info" : "warn"}
          >
            <p ref={announce} tabIndex={-1}>
              {shown.result === "in"
                ? `${shown.name} is checked in.${shown.owing ? " Payment outstanding." : ""}`
                : shown.result === "already"
                  ? `${shown.name} was already checked in ${formatDate(shown.at, DATE_TIME)}.`
                  : shown.result === "canceled"
                    ? `${shown.name} canceled this registration.`
                    : "No registration has that code."}
            </p>
          </Banner>
        ) : null}
      </div>

      {opened ? (
        <Panel title="Scanned code" level={2}>
          <ul className="divided">
            <PersonRow person={opened} />
          </ul>
        </Panel>
      ) : code ? (
        <Banner tone="warn">No registration for this meeting has that code.</Banner>
      ) : null}

      <Panel title="Scan a ticket" level={2}>
        <Stack gap={4}>
          <CodeScanner
            onCode={(text) =>
              void scanner.submit({ intent: "scan", code: text }, { method: "post" })
            }
          />
          <typed.Form method="post" className="cap-cluster">
            <input type="hidden" name="intent" value="scan" />
            <label htmlFor="typed-code" className="cap-sr-only">
              Check-in code
            </label>
            <input
              id="typed-code"
              name="code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="Type a check-in code"
              className="cap-input find"
            />
            <button type="submit" className="cap-btn" data-size="sm">
              Check in
            </button>
          </typed.Form>
        </Stack>
      </Panel>

      <Panel title="Find a person" level={2}>
        <Stack gap={4}>
          <Form method="get" className="cap-cluster" role="search">
            <label htmlFor="q" className="cap-sr-only">
              Find a name, email or badge name
            </label>
            <input
              id="q"
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Find a name, email or badge name"
              className="cap-input find"
            />
            <button type="submit" className="cap-btn" data-size="sm">
              Find
            </button>
          </Form>
          {q && results.length === 0 ? (
            <Empty kind="no-match" title="No registration matches." />
          ) : null}
          {results.length > 0 ? (
            <ul className="divided" aria-label="Registrations found">
              {results.map((person) => (
                <PersonRow key={person.id} person={person} />
              ))}
            </ul>
          ) : null}
        </Stack>
      </Panel>
    </AdminPage>
  );
}
