// The last failure of each thing /health warns about (an AI feature's model call, a purge of the stored pages), kept in D1
// where site-runtime takes a KV: the site has no KV namespace.
import { d1FireStore } from "@dustinedwards/site-runtime/routine";

export const outcomeStore = (db: D1Database) => d1FireStore(db, "ai_outcomes");
