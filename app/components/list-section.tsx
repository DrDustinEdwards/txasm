import type { ReactNode } from "react";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import "~/styles/admin-forms.css";

/** A part of a page that holds several lists: its heading with what belongs beside it (a count, an Add button), then its content. */
export function ListSection({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Stack as="section" gap={3} aria-labelledby={id}>
      <div className="list-section-head">
        <Title as="h2" size={4} id={id}>
          {title}
        </Title>
        {aside}
      </div>
      {children}
    </Stack>
  );
}
