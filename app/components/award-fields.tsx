import { Field, TextField } from "capsomer/react/field";

const RICH_HELP = "Takes italics, superscript and subscript.";

/** An award's name, slug, namesake bio and description: the same fields to add an award and to edit one. */
export function AwardTextFields({
  award,
}: {
  award?: { name: string; slug: string; namesakeBio: string | null; description: string | null };
}) {
  return (
    <>
      <div className="cap-grid" data-cols="2">
        <TextField id="name" label="Name" name="name" required defaultValue={award?.name ?? ""} />
        <TextField
          id="slug"
          label="Slug"
          name="slug"
          placeholder="s-e-sulkin-award"
          defaultValue={award?.slug ?? ""}
        />
      </div>
      <Field label="Namesake Bio" id="namesakeBio" help={RICH_HELP}>
        <textarea
          id="namesakeBio"
          name="namesakeBio"
          rows={3}
          defaultValue={award?.namesakeBio ?? ""}
          className="cap-input"
        />
      </Field>
      <Field label="Description" id="description" help={RICH_HELP}>
        <textarea
          id="description"
          name="description"
          rows={2}
          defaultValue={award?.description ?? ""}
          className="cap-input"
        />
      </Field>
    </>
  );
}
