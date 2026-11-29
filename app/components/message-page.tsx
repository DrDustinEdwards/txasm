import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import type { ReactNode } from "react";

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
    <div className="cap-column cap-stack" data-width="narrow" data-gap="6">
      <Stack gap={3}>
        <Title as="h1" size={2}>
          {title}
        </Title>
        {text ? <p>{text}</p> : null}
      </Stack>
      <div>{action}</div>
    </div>
  );
}

// An emailed link's page: one plain form that posts to this URL, token and all, and follows the redirect.
export function ConfirmLinkForm({
  title,
  button,
  limited,
}: {
  title: string;
  button: string;
  limited: boolean;
}) {
  return (
    <div className="cap-column cap-stack" data-width="narrow" data-gap="6">
      <Title as="h1" size={2}>
        {title}
      </Title>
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
    </div>
  );
}
