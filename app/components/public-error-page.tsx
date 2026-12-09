import type { ReactNode } from "react";
import { ErrorPage } from "capsomer/react/error-page";
import { Title } from "capsomer/react/text";

/**
 * Capsomer's error page inside the public frame, with its heading in the page-title pattern every page shares (Title
 * size 2, in the place every page's h1 takes) rather than the error page's large centered poster title. The frame's
 * main wraps it, so the page is a div: one main.
 */
export function PublicErrorPage({ error, actions }: { error: unknown; actions?: ReactNode }) {
  return (
    <ErrorPage
      error={error}
      home="/"
      as="div"
      className="txasm-error"
      actions={actions}
      hero={(words) => (
        <Title as="h1" size={2}>
          {words.title}
        </Title>
      )}
    />
  );
}
