import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import type { ReactNode } from "react";

// The narrow single column both pages sit in, with the page's h1.
function NarrowPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="cap-column cap-stack" data-width="narrow" data-gap="6">
      <Title as="h1" size={2}>
        {title}
      </Title>
      {children}
    </div>
  );
}

export function MessagePage({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action: ReactNode;
}) {
  return (
    <NarrowPage title={title}>
      {text ? <p>{text}</p> : null}
      <div>{action}</div>
    </NarrowPage>
  );
}

// An emailed link's page: one plain form that posts to this URL, token and all, and follows the redirect.
export function ConfirmLinkForm({
  title,
  text,
  button,
  limited,
}: {
  title: string;
  text?: string;
  button: string;
  limited: boolean;
}) {
  return (
    <NarrowPage title={title}>
      {text ? <p>{text}</p> : null}
      <Stack as="form" method="post">
        {limited ? (
          <p role="alert" className="cap-field-error">
            Too many tries. Wait a minute, then try again.
          </p>
        ) : null}
        <div>
          <button type="submit" className="cap-btn" data-variant="primary">
            {button}
          </button>
        </div>
      </Stack>
    </NarrowPage>
  );
}
