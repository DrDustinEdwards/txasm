import { useRouteLoaderData } from "react-router";
import { formatBytes } from "capsomer/behavior/format";
import { CopyButton } from "capsomer/react/copy";
import { ButtonLink } from "capsomer/react/link";
import { Panel } from "capsomer/react/panel";
import { RecordFacts } from "capsomer/react/record-facts";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import type { Route } from "./+types/admin.media-kit";
import type { loader as rootLoader } from "~/root";
import { AdminPage } from "~/components/admin-page";
import { requireAdminEntry } from "~/lib/auth.server";
import {
  BRAND_COLORS,
  hexToRgb,
  LOGO_VERSIONS,
  MEDIA_KIT_DIR,
  MIN_FULL_LOGO_PX,
  MIN_MARK_PX,
  NAVY,
  TYPEFACES,
  WHITE,
  type KitFile,
  type LogoVersion,
} from "~/lib/media-kit";
import manifest from "~/lib/media-kit-manifest.json";
import { pageTitle } from "~/lib/site-meta";
import "capsomer/copy.css";
import "capsomer/link-file.css";
import "capsomer/record-facts.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Media Kit"));
}

// The same people as Features: an admin, an officer with an area, a chair. It changes nothing.
export async function loader({ request }: Route.LoaderArgs) {
  await requireAdminEntry(request);
  return null;
}

const FILES = new Map<string, KitFile>([...manifest.files, manifest.zip].map((f) => [f.name, f]));

function file(name: string): KitFile {
  const found = FILES.get(name);
  if (!found) throw new Error(`${name} is not in the media kit manifest`);
  return found;
}

const href = (name: string) => `${MEDIA_KIT_DIR}/${name}`;

function pngLabel(f: KitFile): string {
  return f.width && f.height === f.width ? `PNG, ${f.width} px square` : `PNG, ${f.width} px wide`;
}

function Download({ name, label, kind }: { name: string; label: string; kind: string }) {
  const f = file(name);
  return (
    <li>
      <a href={href(name)} download data-link="file">
        {label}
        <span className="cap-sr-only">, {kind}</span>
      </a>{" "}
      <span className="cap-link-meta">{formatBytes(f.bytes)}</span>
    </li>
  );
}

function LogoCard({ version }: { version: LogoVersion }) {
  const [width, height] = version.size;
  const shape = width === height ? "square" : height > width ? "tall" : "wide";
  const preview = version.svg || version.pngs[0]!;
  return (
    <Panel title={version.title} level={3}>
      <Stack gap={4}>
        <div
          className="media-kit-stage"
          data-shape={shape}
          style={{ background: version.on === "navy" ? NAVY : WHITE }}
        >
          <img src={href(preview)} alt={version.alt} width={width} height={height} />
        </div>
        <Text tone="muted">{version.note}</Text>
        <ul className="media-kit-files">
          {version.svg ? <Download name={version.svg} label="SVG" kind={version.title} /> : null}
          {version.pngs.map((png) => (
            <Download key={png} name={png} label={pngLabel(file(png))} kind={version.title} />
          ))}
        </ul>
      </Stack>
    </Panel>
  );
}

export default function AdminMediaKit() {
  const names = useRouteLoaderData<typeof rootLoader>("root")?.settings;
  const nameFacts = [
    { label: "Full Name", value: names?.orgFullName },
    { label: "Short Form", value: names?.shortName },
    { label: "Display Name", value: names?.orgName },
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact.value));
  const zip = file(manifest.zip.name);

  return (
    <AdminPage
      title="Media Kit"
      actions={
        <>
          <ButtonLink variant="primary" href={href(zip.name)} download>
            Download All
          </ButtonLink>
          <span className="cap-link-meta">ZIP, {formatBytes(zip.bytes)}</span>
        </>
      }
    >
      <Stack gap={8}>
        <section aria-labelledby="mk-logos">
          <Stack gap={4}>
            <Title as="h2" size={4} id="mk-logos">
              Logos
            </Title>
            <div className="media-kit-grid">
              {LOGO_VERSIONS.map((version) => (
                <LogoCard key={version.id} version={version} />
              ))}
            </div>
          </Stack>
        </section>

        <section aria-labelledby="mk-colors">
          <Stack gap={4}>
            <Title as="h2" size={4} id="mk-colors">
              Colors
            </Title>
            <ul className="media-kit-grid media-kit-swatches">
              {BRAND_COLORS.map((color) => {
                const rgb = hexToRgb(color.hex).join(", ");
                return (
                  <li key={color.hex} className="media-kit-swatch">
                    <div
                      className="media-kit-chip"
                      style={{ background: color.hex }}
                      role="img"
                      aria-label={`${color.name} Swatch`}
                    />
                    <Title as="h3" size={5}>
                      {color.name}
                    </Title>
                    <Text tone="muted">{color.use}</Text>
                    <dl className="media-kit-values">
                      <div>
                        <dt>Hex</dt>
                        <dd>
                          <code>{color.hex}</code>
                          <CopyButton
                            text={color.hex}
                            variant="quiet"
                            size="sm"
                            aria-label={`Copy ${color.name} Hex`}
                          >
                            Copy
                          </CopyButton>
                        </dd>
                      </div>
                      <div>
                        <dt>RGB</dt>
                        <dd>
                          <code>{rgb}</code>
                          <CopyButton
                            text={rgb}
                            variant="quiet"
                            size="sm"
                            aria-label={`Copy ${color.name} RGB`}
                          >
                            Copy
                          </CopyButton>
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </Stack>
        </section>

        <section aria-labelledby="mk-type">
          <Stack gap={4}>
            <Title as="h2" size={4} id="mk-type">
              Typefaces
            </Title>
            <ul className="media-kit-list">
              {TYPEFACES.map((face) => (
                <li key={face.name}>
                  <Title as="h3" size={5}>
                    {face.name}
                  </Title>
                  <Text tone="muted">{face.use}</Text>
                </li>
              ))}
            </ul>
          </Stack>
        </section>

        {nameFacts.length > 0 ? (
          <section aria-labelledby="mk-name">
            <Stack gap={4}>
              <Title as="h2" size={4} id="mk-name">
                Organization Name
              </Title>
              <RecordFacts facts={nameFacts} />
            </Stack>
          </section>
        ) : null}

        <section aria-labelledby="mk-rules">
          <Stack gap={4}>
            <Title as="h2" size={4} id="mk-rules">
              Using the Logo
            </Title>
            <ul className="media-kit-rules">
              <li>Leave clear space on every side equal to the width of the letter T in TX.</li>
              <li>
                Do not show the full logo narrower than {MIN_FULL_LOGO_PX} px on screen or 1.5 in in
                print, or the mark alone smaller than {MIN_MARK_PX} px or 0.25 in.
              </li>
              <li>
                On navy and other dark backgrounds use the white logo. On white and light
                backgrounds use the full logo, or the navy logo for one-color printing.
              </li>
              <li>Do not recolor the logo, and do not stretch, rotate, or crop it.</li>
            </ul>
          </Stack>
        </section>
      </Stack>
    </AdminPage>
  );
}
