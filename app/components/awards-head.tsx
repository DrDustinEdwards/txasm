import "capsomer/tabs.css";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { TabLink, TabsNav } from "capsomer/react/tabs";
import { routerRenderLink } from "capsomer/react/link";

const PAGES = [
  { id: "awards", href: "/awards", label: "Awards" },
  { id: "recipients", href: "/awardees", label: "Award Recipients" },
  { id: "nominations", href: "/award-nominations", label: "Award Nominations" },
] as const;

/** The one header of the three awards pages: the page's name, then the same three links with the current one marked. */
export function AwardsHead({
  title,
  current,
}: {
  title: string;
  current: (typeof PAGES)[number]["id"];
}) {
  return (
    <Stack as="header" gap={4}>
      <Title as="h1" size={2}>
        {title}
      </Title>
      <TabsNav aria-label="Awards pages" variant="line" renderLink={routerRenderLink}>
        {PAGES.map((page) => (
          <TabLink key={page.id} href={page.href} current={page.id === current}>
            {page.label}
          </TabLink>
        ))}
      </TabsNav>
    </Stack>
  );
}
