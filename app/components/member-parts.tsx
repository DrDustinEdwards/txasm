import type { ReactNode } from "react";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Text, Title } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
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
