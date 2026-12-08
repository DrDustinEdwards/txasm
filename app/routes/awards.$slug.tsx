import "../styles/awards.css";
import { Title } from "capsomer/react/text";
import { decadeOf, yearRange } from "~/lib/award-format";
import { Stack } from "capsomer/react/stack";
import { ButtonLink, routerRenderLink } from "capsomer/react/link";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { Empty } from "capsomer/react/empty";
import type { Route } from "./+types/awards.$slug";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { NotFoundError, getDataAccess } from "~/lib/data-access";
import { SITE_NAME, pageHead } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { goneResponse, renameRedirect } from "@dustinedwards/site-runtime/url";
import { GONE } from "~/lib/site-meta";
import { RichText } from "capsomer/react/trusted-html";

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const award = loaderData?.award;
  const name = award?.name ?? "Award";
  return pageHead(matches, {
    path: location.pathname,
    name,
    breadcrumbs: [
      { name: SITE_NAME, path: "/" },
      { name: "Awards", path: "/awards" },
      { name, path: location.pathname },
    ],
    description: award?.description
      ? `${htmlToText(award.description)} ${name} recipients from the Texas Branch ASM, by year.`
      : `The ${name} of the Texas Branch of the American Society for Microbiology and its recipients, by year.`,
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
        new Response("Award not found", { status: 404 })
      );
    }
    throw error;
  }
}

export default function AwardPage({ loaderData }: Route.ComponentProps) {
  const { award, years } = loaderData;

  // Years arrive newest first; group them by decade for the jump links and the headings.
  const decades: Array<{ decade: string; years: typeof years }> = [];
  for (const group of years) {
    const decade = decadeOf(group.year);
    const last = decades[decades.length - 1];
    if (last && last.decade === decade) last.years.push(group);
    else decades.push({ decade, years: [group] });
  }
  const total = years.reduce(
    (n, g) => n + g.categories.reduce((m, c) => m + c.recipients.length, 0),
    0,
  );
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
        {total > 0 ? (
          <dl className="aw-facts">
            <div>
              <dt>Recipients</dt>
              <dd>{total}</dd>
            </div>
            <div>
              <dt>Years on record</dt>
              <dd>{yearRange(years[years.length - 1].year, years[0].year)}</dd>
            </div>
          </dl>
        ) : null}
        <div>
          <ButtonLink to="/award-nominations">Nomination rules</ButtonLink>
        </div>
      </Stack>

      {award.namesakeBio ? (
        <section aria-labelledby="namesake">
          <Stack gap={2}>
            <Title as="h2" size={4} id="namesake">
              About the namesake
            </Title>
            <RichText as="p" className="aw-lead" html={award.namesakeBio} />
          </Stack>
        </section>
      ) : null}

      {years.length === 0 ? (
        <section aria-label="Recipients">
          <Empty kind="nothing-yet" title="No recipients yet." />
        </section>
      ) : (
        <>
          {decades.length > 1 ? (
            <nav aria-label="Jump to a year">
              <dl className="aw-jump">
                {decades.map((d) => (
                  <div key={d.decade}>
                    <dt>{d.decade}</dt>
                    <dd>
                      {d.years.map((g) => (
                        <a key={g.year} href={`#${yearId(g.year)}`}>
                          {g.year}
                        </a>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </nav>
          ) : null}

          {decades.map((d) => (
            <section key={d.decade} className="aw-decade" aria-labelledby={`d-${d.decade}`}>
              <Title as="h2" size={4} id={`d-${d.decade}`}>
                {d.decade}
              </Title>
              {d.years.map((group) => {
                return (
                  <div key={group.year} className="aw-year" id={yearId(group.year)}>
                    <Title as="h3" size={5}>
                      {group.year}
                    </Title>
                    <div>
                      {group.categories.map((bucket, index) => (
                        <div key={bucket.category ?? `none-${index}`}>
                          {bucket.category ? <h4 className="aw-cat">{bucket.category}</h4> : null}
                          <ul className="aw-people" data-plain={plain || undefined}>
                            {bucket.recipients.map((r) => (
                              <li key={r.id}>
                                {plain ? null : <span className="aw-place">{r.placement}</span>}
                                <span className="aw-who">{r.personName}</span>
                                <span className="aw-where">{r.institution}</span>
                                <span className="aw-with">
                                  {r.mentor ? `Mentor: ${r.mentor}` : ""}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </>
      )}
    </Stack>
  );
}
