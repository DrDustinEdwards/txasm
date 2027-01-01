import type { ReactNode } from "react";
import { useRouteLoaderData } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { routerRenderLink } from "capsomer/react/link";
import "capsomer/breadcrumb.css";

type Crumb = { label: string; href?: string };

/**
 * The frame of every admin page, so the heading sits in one place: the breadcrumb on a page inside a section (none on
 * a top-level page), the title with the page's main action beside it.
 */
export function AdminPage({
  title,
  crumbs,
  edition,
  parent,
  current,
  actions,
  badges,
  narrow = false,
  children,
}: {
  title: ReactNode;
  crumbs?: Crumb[];
  edition?: { id: string; name: string; status?: string };
  parent?: Crumb;
  current?: string;
  actions?: ReactNode;
  /** The record's status pills, beside its name: a detail page's header is the name, its status and its one primary action. */
  badges?: ReactNode;
  narrow?: boolean;
  children: ReactNode;
}) {
  const here = current ?? (typeof title === "string" ? title : undefined);
  // The list of meetings is the officers' home; a chair's is the Chair Portal.
  const who = useRouteLoaderData<{ isAdmin: boolean; areas: readonly string[] }>(
    "routes/admin.layout",
  );
  const home =
    !who || who.isAdmin || who.areas.length > 0
      ? { label: "Meetings", href: "/admin" }
      : { label: "Chair Portal", href: "/chair" };
  const parents: Crumb[] =
    crumbs ??
    (edition
      ? [
          home,
          ...(here === edition.name
            ? []
            : [{ label: edition.name, href: `/admin/editions/${edition.id}` }]),
          ...(parent ? [parent] : []),
        ]
      : []);
  const trail = parents.length > 0 && here ? [...parents, { label: here }] : [];
  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        {trail.length > 0 ? (
          <Breadcrumb renderLink={routerRenderLink} items={trail} maxItems={3} />
        ) : null}
        <div className="cap-spread">
          {badges ? (
            <div className="detail-head">
              <h1 className="page-title">{title}</h1>
              {badges}
            </div>
          ) : (
            <h1 className="page-title">{title}</h1>
          )}
          {actions ? (
            <div className="cap-cluster" data-tour="actions">
              {actions}
            </div>
          ) : null}
        </div>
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
