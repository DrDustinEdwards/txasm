import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { DATE_RANGE, MEETING_ZONE } from "~/lib/format";
import { Stack } from "capsomer/react/stack";
import { Form, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { ButtonLink, Link } from "capsomer/react/link";
import { Text } from "capsomer/react/text";
import { StaticStatTile, StatTiles } from "capsomer/react/stat-tile";
import { dateRange } from "capsomer/behavior/time";
import { EditionStatusPill } from "~/components/edition-status-pill";
import "capsomer/stat-tile.css";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.editions.$editionId";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin, requireAdminEdition } from "~/lib/auth.server";
import { ValidationError, getDataAccess, type EditionPatch } from "~/lib/data-access";
import {
  EDITION_STATUSES,
  EDITION_STATUS_LABELS,
  SEASON_LABELS,
  type EditionStatus,
  type Season,
} from "~/lib/vocab";
import { DateTimeField, TextField } from "capsomer/react/field";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT, parseDateTime } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Edit meeting"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireAdminEdition(request, params.editionId);
  const [registrations, abstracts, reviewers] = await Promise.all([
    da.registrations.listForEdition(actor, params.editionId),
    da.abstracts.listForEdition(actor, params.editionId),
    da.roles.listReviewersForEdition(actor, params.editionId),
  ]);
  return {
    edition,
    counts: {
      registered: registrations.filter((r) => r.status === "active").length,
      abstracts: abstracts.length,
      needReviewer: abstracts.filter((a) => a.assignmentCount === 0).length,
      reviewers: reviewers.length,
    },
  };
}

// An empty field uses the platform default word limit (null); anything else must be a whole number.
function parseWordLimit(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new ValidationError("The word limit must be a whole number.");
  return n;
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const form = await readForm(request, FORM_LIMIT);
  if (form.get("intent") === "rename") {
    try {
      const { env } = context.get(cloudflareContext);
      const season = String(form.get("season") ?? "") as Season;
      await getDataAccess(env).editions.rename(actor, params.editionId, {
        name: String(form.get("name") ?? ""),
        season,
        year: Number(form.get("year")),
      });
    } catch (error) {
      return formError(error);
    }
    return { ok: "Name saved." };
  }
  const status = String(form.get("status") ?? "");

  if (!EDITION_STATUSES.includes(status as EditionStatus)) {
    return { error: "Choose a valid status." };
  }

  try {
    const patch: EditionPatch = {
      status: status as EditionStatus,
      registrationOpensAt: parseDateTime(form.get("registrationOpensAt")),
      registrationClosesAt: parseDateTime(form.get("registrationClosesAt")),
      submissionOpensAt: parseDateTime(form.get("submissionOpensAt")),
      submissionDeadline: parseDateTime(form.get("submissionDeadline")),
      reviewDeadline: parseDateTime(form.get("reviewDeadline")),
      abstractWordLimit: parseWordLimit(form.get("abstractWordLimit")),
      meetingStartsAt: parseDateTime(form.get("meetingStartsAt")),
      meetingEndsAt: parseDateTime(form.get("meetingEndsAt")),
      venueName: String(form.get("venueName") ?? ""),
      venueAddress: String(form.get("venueAddress") ?? ""),
      city: String(form.get("city") ?? ""),
      paymentInstructions: String(form.get("paymentInstructions") ?? ""),
    };
    const { env } = context.get(cloudflareContext);
    await getDataAccess(env).editions.update(actor, params.editionId, patch);
  } catch (error) {
    return formError(error);
  }

  return { ok: "Meeting saved." };
}

type Step = { to: string; label: string; detail: string };

function StepList({ title, steps }: { title: string; steps: Step[] }) {
  return (
    <Panel title={title} level={2} size="sm">
      <ul className="divided">
        {steps.map((step) => (
          <li key={step.to} className="row-pad">
            <Stack gap={1}>
              <Link to={step.to}>
                <strong>{step.label}</strong>
              </Link>
              <Text as="span" size="small" tone="muted">
                {step.detail}
              </Text>
            </Stack>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default function EditEdition({ loaderData }: Route.ComponentProps) {
  const { edition, counts } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);
  const base = `/admin/editions/${edition.id}`;
  const when = dateRange(edition.meetingStartsAt, edition.meetingEndsAt, DATE_RANGE);
  const where = [edition.venueName, edition.city].filter(Boolean).join(", ");

  return (
    <div className="form-page cap-stack" data-gap="6">
      <Stack gap={3}>
        <div className="cap-cluster">
          <h1 className="page-title">{edition.name}</h1>
          <EditionStatusPill status={edition.status} />
        </div>
        <Text tone="muted">
          {[`${SEASON_LABELS[edition.season as Season]} ${edition.year}`, when, where]
            .filter(Boolean)
            .join(" \u00b7 ")}
        </Text>
      </Stack>

      <div className="tiles-compact">
        <StatTiles label="This meeting so far" layout="grid">
          <StaticStatTile label="Registered" figure={counts.registered} />
          <StaticStatTile label="Abstracts" figure={counts.abstracts} />
          <StaticStatTile
            label="No reviewer yet"
            figure={counts.needReviewer}
            tone={counts.needReviewer > 0 ? "warn" : "ok"}
          />
          <StaticStatTile label="Reviewers" figure={counts.reviewers} />
        </StatTiles>
      </div>

      <div className="cap-grid" data-cols="3">
        <StepList
          title="Set up"
          steps={[
            { to: `${base}/categories`, label: "Registration fees", detail: "Prices and add-ons." },
            {
              to: `${base}/abstract-categories`,
              label: "Abstract categories",
              detail: "The topics authors choose from.",
            },
            {
              to: `${base}/roles`,
              label: "Chairs, reviewers and judges",
              detail: "Who can sign in to help.",
            },
            { to: `${base}/speakers`, label: "Invited speakers", detail: "Keynotes and lectures." },
            { to: `${base}/sponsors`, label: "Sponsors", detail: "Who supports the meeting." },
          ]}
        />
        <StepList
          title="Choose the talks"
          steps={[
            {
              to: `${base}/review`,
              label: "Assign reviewers",
              detail: `${counts.abstracts} abstracts, ${counts.needReviewer} without a reviewer.`,
            },
            {
              to: `${base}/decisions`,
              label: "Decisions",
              detail: "Accept, decline, then release.",
            },
            {
              to: `${base}/judging`,
              label: "Student award judging",
              detail: "Judges, rubric and results.",
            },
          ]}
        />
        <StepList
          title="Run the meeting"
          steps={[
            {
              to: `${base}/registrations`,
              label: "Registrations",
              detail: `${counts.registered} registered. Payments and check-in.`,
            },
            {
              to: `${base}/program`,
              label: "Program",
              detail: "Sessions, talks and the program PDF.",
            },
            {
              to: `${base}/book`,
              label: "Abstract book",
              detail: "The book of accepted abstracts.",
            },
            {
              to: `${base}/people`,
              label: "Who served",
              detail: "The record of who served, for the public page.",
            },
          ]}
        />
      </div>

      <FormStatus status={status} />

      <Panel title="Name and web address" level={2}>
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="rename" />
          <TextField
            id="name"
            name="name"
            label="Name"
            type="text"
            required
            defaultValue={edition.name}
          />
          <div className="cap-grid" data-cols="2">
            <Stack gap={2}>
              <label htmlFor="season" className="cap-field-label">
                Season
              </label>
              <select
                id="season"
                name="season"
                defaultValue={edition.season}
                className="cap-select"
              >
                {Object.entries(SEASON_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Stack>
            <TextField
              id="year"
              name="year"
              label="Year"
              type="number"
              required
              defaultValue={edition.year}
              help={`The meeting's pages live at /meetings/${edition.slug}. Changing the season or year moves them, so links to the old address stop working.`}
            />
          </div>
          <div>
            <button type="submit" disabled={submitting} className="cap-btn">
              Save name
            </button>
          </div>
        </Stack>
      </Panel>

      <Stack as={Form} method="post" noValidate>
        <Panel title="Stage and place" level={2}>
          <Stack>
            <Text size="small" tone="muted">
              Dates and times here are Central Time (CST or CDT), the same as on the public pages.
            </Text>
            <div className="cap-grid" data-cols="2">
              <Stack gap={2}>
                <label htmlFor="status" className="cap-field-label">
                  Stage
                </label>
                <select
                  id="status"
                  name="status"
                  defaultValue={edition.status}
                  className="cap-select"
                >
                  {EDITION_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {EDITION_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </Stack>
              <TextField
                id="venueName"
                label="Venue"
                name="venueName"
                type="text"
                defaultValue={edition.venueName ?? ""}
                placeholder="University Conference Center"
              />
            </div>
            <div className="cap-grid" data-cols="2">
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="meetingStartsAt"
                name="meetingStartsAt"
                label="Starts"
                defaultDate={edition.meetingStartsAt}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="meetingEndsAt"
                name="meetingEndsAt"
                label="Ends"
                defaultDate={edition.meetingEndsAt}
              />
            </div>
            <div className="cap-grid" data-cols="2">
              <TextField
                id="venueAddress"
                label="Address"
                name="venueAddress"
                type="text"
                defaultValue={edition.venueAddress ?? ""}
              />
              <TextField
                id="city"
                label="City"
                name="city"
                type="text"
                defaultValue={edition.city ?? ""}
              />
            </div>
          </Stack>
        </Panel>

        <Panel title="Registration and abstract dates" level={2}>
          <Stack>
            <Text size="small" tone="muted">
              Dates and times here are Central Time (CST or CDT), the same as on the public pages.
            </Text>
            <div className="cap-grid" data-cols="2">
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="registrationOpensAt"
                name="registrationOpensAt"
                label="Registration opens"
                defaultDate={edition.registrationOpensAt}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="registrationClosesAt"
                name="registrationClosesAt"
                label="Registration closes"
                defaultDate={edition.registrationClosesAt}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="submissionOpensAt"
                name="submissionOpensAt"
                label="Abstracts open"
                defaultDate={edition.submissionOpensAt}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="submissionDeadline"
                name="submissionDeadline"
                label="Abstracts due"
                defaultDate={edition.submissionDeadline}
              />
              <DateTimeField
                timeZone={MEETING_ZONE}
                id="reviewDeadline"
                name="reviewDeadline"
                label="Reviews due"
                defaultDate={edition.reviewDeadline}
              />
              <TextField
                id="abstractWordLimit"
                label="Abstract word limit"
                name="abstractWordLimit"
                type="number"
                min={1}
                defaultValue={edition.abstractWordLimit ?? ""}
                placeholder="Platform default"
              />
            </div>
          </Stack>
        </Panel>

        <Panel title="Paying" level={2}>
          <div className="cap-field">
            <label htmlFor="paymentInstructions" className="cap-field-label">
              How to pay
            </label>
            <textarea
              id="paymentInstructions"
              name="paymentInstructions"
              rows={4}
              maxLength={1500}
              aria-describedby="paymentInstructions-help"
              defaultValue={edition.paymentInstructions ?? ""}
              className="cap-input"
            />
            <p id="paymentInstructions-help" className="cap-field-help">
              Shown on the register page. Say who to make a check out to, where to send it, and who
              to ask. Leave it empty if you have nothing to add.
            </p>
          </div>
        </Panel>

        <div className="cap-cluster">
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Saving..." : "Save changes"}
          </button>
          <ButtonLink to="/admin" variant="link">
            Cancel
          </ButtonLink>
        </div>
      </Stack>
    </div>
  );
}
