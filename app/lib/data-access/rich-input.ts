import { nestsTooDeep, sanitizeBody as body, sanitizeTitle as title } from "../richtext";
import { ValidationError } from "./core";

// Rich text as a person sends it: refused when it is nested past what the sanitizer can walk, sanitized otherwise.
const typed = (sanitize: (input: string) => string) => (input: string) => {
  if (nestsTooDeep(input)) {
    throw new ValidationError("The formatting is nested too deeply. Paste it as plain text.");
  }
  return sanitize(input);
};

export const sanitizeBody = typed(body);
export const sanitizeTitle = typed(title);
