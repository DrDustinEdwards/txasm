import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { htmlToText } from "@drdustinedwards/site-helpers/text";

/**
 * The left of a compact abstract row: its tick box (a spacer where it cannot be ticked), then its title and authors.
 * The box belongs to the form named by `form`, so a row's own forms stay separate.
 */
export function AbstractPickHead({
  abstract,
  form,
  showBox,
  picked,
  onPick,
}: {
  abstract: { id: string; title: string; authorNames: string[] };
  form: string;
  showBox: boolean;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <>
      {showBox ? (
        <label className="cap-check">
          <input
            type="checkbox"
            name="abstractId"
            value={abstract.id}
            form={form}
            checked={picked}
            onChange={onPick}
          />
          <span className="cap-sr-only">Tick {htmlToText(abstract.title)}</span>
        </label>
      ) : (
        <span aria-hidden="true" className="pick-spacer" />
      )}
      <Stack gap={1}>
        <strong>
          <RichText
            as="span"
            html={abstract.title}
            fallback={<span className="cap-muted">Untitled</span>}
          />
        </strong>
        <Text as="span" size="small" tone="muted">
          {abstract.authorNames.length > 0 ? abstract.authorNames.join(", ") : "No authors listed"}
        </Text>
      </Stack>
    </>
  );
}
