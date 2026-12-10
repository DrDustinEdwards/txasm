import { Banner } from "capsomer/react/banner";
import { TEST_BANNER } from "~/lib/test-meeting-access";

/** The notice at the top of every public and admin page of a test meeting (docs/test-meeting.md). */
export function TestBanner() {
  return (
    <div className="cap-page" data-test-banner>
      <Banner tone="warn" title={TEST_BANNER.title}>
        {TEST_BANNER.text}
      </Banner>
    </div>
  );
}
