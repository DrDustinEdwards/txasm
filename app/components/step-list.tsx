import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Link } from "capsomer/react/link";
import { Panel } from "capsomer/react/panel";

export type Step = { to: string; label: string; detail: string };

/** A short list of pages, each with one line on what it is for: the meeting page's groups, and the chair's front door. */
export function StepList({ title, steps }: { title: string; steps: Step[] }) {
  return (
    <Panel title={title} level={2} size="sm">
      <ul className="divided">
        {steps.map((step) => (
          <li key={step.to} className="row-pad">
            <Stack gap={1}>
              <Link to={step.to}>
                <strong>{step.label}</strong>
              </Link>
              <Text as="span" size="small" tone="muted">
                {step.detail}
              </Text>
            </Stack>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
