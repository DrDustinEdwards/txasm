import { TextField } from "capsomer/react/field";

export function SortOrderField({
  id,
  defaultValue = 0,
  label = "Sort Order",
  labelHidden = false,
  help,
}: {
  id: string;
  defaultValue?: number;
  label?: string;
  labelHidden?: boolean;
  help?: string;
}) {
  return (
    <TextField
      id={id}
      label={label}
      labelHidden={labelHidden}
      help={help}
      name="sortOrder"
      type="number"
      step="1"
      defaultValue={defaultValue}
    />
  );
}
