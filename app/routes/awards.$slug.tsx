import "../styles/awards.css";
import { yearText } from "~/lib/year-range";
import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { routerRenderLink } from "capsomer/react/link";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { Empty } from "capsomer/react/empty";
import type { Route } from "./+types/awards.$slug";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { NotFoundError, getDataAccess } from "~/lib/data-access";
import { pageHead, siteLabels, siteNameOf } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { goneResponse, renameRedirect } from "@dustinedwards/site-runtime/url";
import { GONE } from "~/lib/site-meta";
import { RichText } from "capsomer/react/trusted-html";
import { PersonLink } from "~/components/person-link";

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const award = loaderData?.award;
  const name = award?.name ?? "Award";
  return pageHead(matches, {
    path: location.pathname,
    name,
    breadcrumbs: [
      { name: siteNameOf(matches), path: "/" },
      { name: PAGES.awards.name, path: PAGES.awards.path },
      { name, path: location.pathname },
    ],
    description: award?.description
      ? `${htmlToText(award.description)} ${name} recipients from the ${siteNameOf(matches)}, by year.`
      : `The ${name} of the ${siteLabels(matches).full} and its recipients, by year.`,
  });
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    const { award, years } = await da.awards.getBySlug(params.slug);
    return {
      award: {
        name: award.name,
        namesakeBio: award.namesakeBio,
        description: award.description,
      },
      years,
    };
  } catch (error) {
    // No award at this slug: 410 for one on GONE, a permanent redirect for a slug an award was renamed from (a chain
    // followed to its end), else 404. The root ErrorBoundary draws the 410 and the 404.
    if (error instanceof NotFoundError) {
      throw (
        goneResponse(request, GONE) ??
        (await renameRedirect(request, {
          prefix: "/awards/",
          renames: (slug) => da.awards.renamedSlug(slug),
        })) ??
        new Response("Not found", { status: 404 })
      );
    }
    throw error;
  }
}

export default function AwardPage({ loaderData }: Route.ComponentProps) {
  const { award, years } = loaderData;

  // Years arrive newest first, one list.
  // One grid for the whole page: the placement column stays (empty) in a year with none, so names align.
  const plain = years.every((g) =>
    g.categories.every((c) => c.recipients.every((r) => !r.placement)),
  );
  const yearId = (y: string) => `y${y.replace(/[^0-9a-z]+/gi, "-")}`;

  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        <Breadcrumb
          renderLink={routerRenderLink}
          items={[
            { label: "Home", href: "/" },
            { label: "Awards", href: "/awards" },
            { label: award.name },
          ]}
        />
        <Title as="h1" size={2}>
          {award.name}
        </Title>
        <RichText as="p" className="aw-lead" html={award.description} />
      </Stack>

      {award.namesakeBio ? <RichText as="p" className="aw-lead" html={award.namesakeBio} /> : null}

      {years.length === 0 ? (
        <section aria-label="Recipients">
          <Empty kind="nothing-yet" title="No recipients yet." />
        </section>
      ) : (
        <>
          {years.length > 1 ? (
            <nav aria-label="Jump to a year" className="aw-jump">
              {years.map((g) => (
                <a key={g.year} href={`#${yearId(g.year)}`}>
                  {yearText(g.year)}
                </a>
              ))}
            </nav>
          ) : null}

          <section aria-label="Recipients by year">
            {years.map((group) => (
              <div key={group.year} className="aw-year" id={yearId(group.year)}>
                <Title as="h2" size={4}>
                  {yearText(group.year)}
                </Title>
                <div>
                  {group.categories.map((bucket, index) => (
                    <div key={bucket.category ?? `none-${index}`}>
                      {bucket.category ? <h3 className="aw-cat">{bucket.category}</h3> : null}
                      <ul className="aw-people" data-plain={plain || undefined}>
                        {bucket.recipients.map((r) => (
                          <li key={r.id}>
                            {plain ? null : <span className="aw-place">{r.placement}</span>}
                            <span className="aw-who">
                              <PersonLink name={r.personName} profile={r.profile} />
                            </span>
                            <span className="aw-where">{r.institution}</span>
                            <span className="aw-with">
                              {r.mentor ? (
                                <>
                                  Mentor: <PersonLink name={r.mentor} profile={r.mentorProfile} />
                                </>
                              ) : (
                                ""
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>
        </>
      )}
    </Stack>
  );
}
