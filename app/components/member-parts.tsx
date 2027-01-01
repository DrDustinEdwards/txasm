import type { ReactNode } from "react";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { Panel } from "capsomer/react/panel";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Text, Title } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { richTextPlain } from "capsomer/behavior/rich-text-field";
import { CERTIFICATE_KIND_NAMES, type CertificateKind } from "~/lib/data-access/certificates";
import type { AbstractStatus } from "~/lib/vocab";
import { MY_PAGES } from "~/lib/page-names";
import "capsomer/breadcrumb.css";
import "~/styles/member.css";

// The top of a member page: where you are, the title, and one line of facts under it.
export function MemberHead({
  crumbs,
  title,
  facts,
  children,
}: {
  crumbs?: Array<{ label: string; href?: string }>;
  title: ReactNode;
  facts?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="member-head">
      {crumbs ? <Breadcrumb items={crumbs} renderLink={routerRenderLink} /> : null}
      <Title as="h1" size={2}>
        {title}
      </Title>
      {facts ? <p className="member-facts">{facts}</p> : null}
      {children}
    </div>
  );
}

/** The words on the link that opens one's own abstract: never "Edit" for one that cannot be edited. */
export function abstractLinkLabel(status: AbstractStatus, editable: boolean) {
  if (!editable) return "View";
  return status === "draft" ? "Continue" : "View or Edit";
}

// An abstract's title as the link a list row opens it with; the title is rich text.
export function RowTitle({ to, html, fallback }: { to: string; html: string; fallback: string }) {
  return (
    <Text as="span" weight="strong">
      <Link to={to}>
        <RichText as="span" html={html} fallback={fallback} />
      </Link>
    </Text>
  );
}

// The member's own pages side by side, on every one of them, so no page leaves the next one to be found in the account
// menu: abstracts, registrations (with the check-in code) and the record (with certificates).
export function MyPagesNav({ current }: { current: (typeof MY_PAGES)[number]["href"] }) {
  return (
    <nav aria-label="My pages" className="cap-cluster">
      {MY_PAGES.map((page) =>
        page.href === current ? (
          <Text
            key={page.href}
            as="span"
            weight="strong"
            className="member-tap"
            aria-current="page"
          >
            {page.label}
          </Text>
        ) : (
          <Link key={page.href} to={page.href} className="member-tap">
            {page.label}
          </Link>
        ),
      )}
    </nav>
  );
}

/** A member's downloadable certificates (released by the chair), on My Abstracts and My Record alike. */
export function MyCertificates({
  certificates,
  panel = false,
}: {
  /** In a panel, as on My Record beside the other record panels; bare, as the meeting sections of My Abstracts. */
  panel?: boolean;
  certificates: Array<{
    key: string;
    kind: CertificateKind;
    editionId: string;
    editionName: string;
    detail: string;
  }>;
}) {
  if (certificates.length === 0) return null;
  const list = (
    <ul className="member-rows">
      {certificates.map((cert) => (
        <li key={`${cert.kind}-${cert.key}`}>
          <div className="member-row-main">
            <strong>{CERTIFICATE_KIND_NAMES[cert.kind]}</strong>
            <Text size="small" tone="muted">
              {cert.editionName}. <RichText as="span" html={cert.detail} />
            </Text>
          </div>
          <div className="member-row-side">
            <a href={`/certificates/${cert.editionId}/${cert.kind}?key=${cert.key}`}>
              Download
              <span className="cap-sr-only"> the certificate, {richTextPlain(cert.detail)}</span>
            </a>
          </div>
        </li>
      ))}
    </ul>
  );
  if (panel)
    return (
      <Panel title="Certificates" count={certificates.length}>
        {list}
      </Panel>
    );
  return (
    <section aria-labelledby="my-certificates" className="member-section">
      <header>
        <Title as="h2" size={4} id="my-certificates">
          Certificates
        </Title>
      </header>
      {list}
    </section>
  );
}
