import { TextField } from "capsomer/react/field";

export function SortOrderField({
  id,
  defaultValue = 0,
  label = "Sort order",
}: {
  id: string;
  defaultValue?: number;
  label?: string;
}) {
  return (
    <TextField
      id={id}
      label={label}
      name="sortOrder"
      type="number"
      step="1"
      defaultValue={defaultValue}
    />
  );
}
