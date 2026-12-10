import { index, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { createdAt, pk } from "./schema";

// Where mail to an address at the site's domain goes (workers/mail.ts). One row is one inbox an address forwards to, so
// an address with three rows reaches three people. A row with no destination has no inbox of its own: it stands for the
// email of every current officer on the Branch Officers page, so the list follows the officers.
export const mailForward = sqliteTable(
  "mail_forward",
  {
    id: pk(),
    // The part before the @, lower case.
    address: text("address").notNull(),
    destination: text("destination"),
    createdAt: createdAt(),
  },
  (t) => [
    index("ix_mail_forward_address").on(t.address),
    unique("uq_mail_forward").on(t.address, t.destination),
  ],
);
