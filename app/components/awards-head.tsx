import "capsomer/tabs.css";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { TabLink, TabsNav } from "capsomer/react/tabs";
import { routerRenderLink } from "capsomer/react/link";
import { PAGES } from "~/lib/page-names";

// The same three pages, in the same order and by the same names, as the header's Awards menu.
const TABS = ["awards", "awardNominations", "awardees"] as const;

/** The one header of the three awards pages: the page's name, then the same three links with the current one marked. */
export function AwardsHead({ current }: { current: (typeof TABS)[number] }) {
  return (
    <Stack as="header" gap={4}>
      <Title as="h1" size={2}>
        {PAGES[current].name}
      </Title>
      <TabsNav aria-label="Awards pages" variant="line" renderLink={routerRenderLink}>
        {TABS.map((id) => (
          <TabLink key={id} href={PAGES[id].path} current={id === current}>
            {PAGES[id].name}
          </TabLink>
        ))}
      </TabsNav>
    </Stack>
  );
}
