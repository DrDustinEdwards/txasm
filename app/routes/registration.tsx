import "../styles/registration-info.css";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { RichText } from "capsomer/react/trusted-html";
import { formatDate } from "capsomer/behavior/time";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { wrapRendered } from "@drdustinedwards/site-helpers/stored-render";
import type { Route } from "./+types/registration";
import { getDataAccess, refundDeadline } from "~/lib/data-access";
import { pagePreviewContext } from "~/lib/preview-context";
import { pageHead } from "~/lib/site-meta";
import { DATE_MEDIUM } from "~/lib/format";
import { dateRange, venueLine } from "~/lib/meeting-display";

// The same for every reader, so the edge stores it (workers/app.ts); admin and Carrel writes purge it.
export const headers = () => publicPageHeaders();

// The old site's Registration page for the next meeting: when and where, the fees and deadlines, the buttons to
// register and to submit an abstract, then the questions the stored "registration" page answers (written in Carrel).
export async function loader({ context }: Route.LoaderArgs) {
  const preview = context.get(pagePreviewContext);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, upcoming, settings] = await Promise.all([
    preview?.slug === "registration" ? preview.page : da.pages.published("registration"),
    da.editions.listUpcoming(),
    da.settings.get(),
  ]);
  const next = upcoming[0] ?? null;
  if (!next) return { page, meeting: null };
  const edition = await da.editions.get(next.slug);
  const fees = (await da.registrationCategories.listOpen(edition.id)).filter(
    (fee) => fee.kind === "attendance",
  );
  return {
    page,
    meeting: {
      ...next,
      wordLimit: edition.abstractWordLimit ?? settings.defaultAbstractWordLimit,
      earlyUntil: refundDeadline(fees),
      fees: fees.map((fee) => ({
        id: fee.id,
        label: fee.label,
        amount: formatMoney(fee.amountCents, fee.currency),
        early:
          fee.earlyAmountCents !== null && fee.earlyAmountCents !== fee.amountCents
            ? formatMoney(fee.earlyAmountCents, fee.currency)
            : null,
      })),
    },
  };
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/registration",
    name: loaderData?.page?.title ?? "Registration Information",
    description:
      loaderData?.page?.description ||
      "Registration fees, deadlines and abstract submission for the next Texas Branch ASM meeting.",
    search: loaderData?.page?.searchFields,
  });
}

export default function Registration({ loaderData }: Route.ComponentProps) {
  const { page, meeting } = loaderData;
  const day = DATE_MEDIUM;
  const when = meeting ? dateRange(meeting.meetingStartsAt, meeting.meetingEndsAt) : "";
  const where = meeting ? venueLine(meeting.venueName, meeting.city) : "";
  return (
    <Stack gap={7}>
      <Stack as="header" gap={2}>
        <Title as="h1" size={2}>
          Registration Information
        </Title>
        {meeting ? (
          <p className="ri-meeting">
            {meeting.name}
            {where ? <span>{where}</span> : null}
            {when ? <span>{when}</span> : null}
          </p>
        ) : null}
      </Stack>

      {meeting ? (
        <div className="ri-columns">
          <section className="ri-part" aria-labelledby="ri-register">
            <Title as="h2" id="ri-register" size={4}>
              Meeting Registration
            </Title>
            <dl className="ri-dates">
              {meeting.earlyUntil ? (
                <div>
                  <dt>Early deadline</dt>
                  <dd>{formatDate(meeting.earlyUntil, day)}</dd>
                </div>
              ) : null}
              {meeting.registrationClosesAt ? (
                <div>
                  <dt>Registration closes</dt>
                  <dd>{formatDate(meeting.registrationClosesAt, day)}</dd>
                </div>
              ) : null}
            </dl>
            {meeting.fees.length > 0 ? (
              <table className="ri-fees">
                <caption className="cap-sr-only">Registration fees</caption>
                <thead>
                  <tr>
                    <th scope="col">Registration type</th>
                    {meeting.fees.some((f) => f.early) ? (
                      <th scope="col" className="ri-num">
                        Early
                      </th>
                    ) : null}
                    <th scope="col" className="ri-num">
                      Fee
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {meeting.fees.map((fee) => (
                    <tr key={fee.id}>
                      <th scope="row">{fee.label}</th>
                      {meeting.fees.some((f) => f.early) ? (
                        <td className="ri-num">{fee.early ?? fee.amount}</td>
                      ) : null}
                      <td className="ri-num">{fee.amount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {meeting.earlyUntil ? (
              <p className="ri-note">
                Registration fees are not refunded after {formatDate(meeting.earlyUntil, day)}.
              </p>
            ) : null}
            {meeting.registration === "open" ? (
              <div>
                <ButtonLink
                  to={`/meetings/${meeting.slug}/register`}
                  variant="primary"
                  size="lg"
                  data-no-prefetch
                >
                  Register Online
                </ButtonLink>
              </div>
            ) : (
              <p className="ri-note">
                {meeting.registration === "notYet"
                  ? "Registration is not open yet."
                  : "Registration is closed."}
              </p>
            )}
          </section>

          <section className="ri-part" aria-labelledby="ri-submit">
            <Title as="h2" id="ri-submit" size={4}>
              Abstract Submission
            </Title>
            <dl className="ri-dates">
              {meeting.submissionDeadline ? (
                <div>
                  <dt>Deadline</dt>
                  <dd>{formatDate(meeting.submissionDeadline, day)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Word limit</dt>
                <dd>{meeting.wordLimit} words</dd>
              </div>
            </dl>
            {meeting.submission === "open" ? (
              <div>
                <ButtonLink to={`/submit/${meeting.slug}`} size="lg">
                  Submit Online
                </ButtonLink>
              </div>
            ) : (
              <p className="ri-note">
                {meeting.submission === "notYet"
                  ? "Abstract submission is not open yet."
                  : "Abstract submission is closed."}
              </p>
            )}
          </section>
        </div>
      ) : (
        <Empty kind="nothing-yet" title="Registration for the next meeting is not open yet." />
      )}

      {page ? (
        <RichText
          className="page-prose ri-prose"
          html={wrapRendered(page.html, page.renderVersion)}
        />
      ) : null}
    </Stack>
  );
}
