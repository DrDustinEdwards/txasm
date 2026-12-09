import type { ReactNode } from "react";
import { Stack } from "capsomer/react/stack";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { routerRenderLink } from "capsomer/react/link";
import "capsomer/breadcrumb.css";
import { AdminAction } from "./admin-action";
import { EditionStatusPill } from "./edition-status-pill";

type Crumb = { label: string; href?: string };

/**
 * The frame of every admin page, so the heading sits in one place: the breadcrumb on a page inside a section (none on
 * a top-level page), the title with the page's main action beside it. A meeting's page under its Overview also shows the
 * meeting's stage and the control that changes it (an admin's, so a chair sees it labeled Admin only).
 */
export function AdminPage({
  title,
  crumbs,
  edition,
  parent,
  current,
  actions,
  narrow = false,
  children,
}: {
  title: ReactNode;
  crumbs?: Crumb[];
  edition?: { id: string; name: string; status?: string };
  parent?: Crumb;
  current?: string;
  actions?: ReactNode;
  narrow?: boolean;
  children: ReactNode;
}) {
  const here = current ?? (typeof title === "string" ? title : undefined);
  const parents: Crumb[] =
    crumbs ??
    (edition
      ? [
          { label: "Meetings", href: "/admin" },
          ...(here === edition.name
            ? []
            : [{ label: edition.name, href: `/admin/editions/${edition.id}` }]),
          ...(parent ? [parent] : []),
        ]
      : []);
  const trail = parents.length > 0 && here ? [...parents, { label: here }] : [];
  const stage = edition?.status && here !== edition.name ? edition.status : null;
  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        {trail.length > 0 ? (
          <Breadcrumb renderLink={routerRenderLink} items={trail} maxItems={3} />
        ) : null}
        <div className="cap-spread">
          <h1 className="page-title">{title}</h1>
          {actions ? <div className="cap-cluster">{actions}</div> : null}
        </div>
        {edition && stage ? (
          <div className="cap-cluster">
            <EditionStatusPill status={stage} />
            <AdminAction to={`/admin/editions/${edition.id}`}>Change stage</AdminAction>
          </div>
        ) : null}
      </Stack>
      {narrow ? (
        <Stack gap={6} className="form-page">
          {children}
        </Stack>
      ) : (
        children
      )}
    </Stack>
  );
}
