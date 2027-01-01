import { Banner } from "capsomer/react/banner";

/** The notice at the top of every public and admin page of a test meeting (docs/test-meeting.md). */
export function TestBanner() {
  return (
    <div className="cap-page" data-test-banner>
      <Banner tone="warn">
        <strong>Test Meeting.</strong> Nothing here is real. Only a fee marked Real Payment takes
        money.
      </Banner>
    </div>
  );
}
