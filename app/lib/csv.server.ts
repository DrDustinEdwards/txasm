import { csvResponse, toCsv } from "@dustinedwards/site-runtime/csv";

/** Rows as a CSV file to download, the first row its headings. Never cached: it holds people's details. */
export const csvFile = (filename: string, [header = [], ...rows]: unknown[][]): Response =>
  csvResponse(toCsv(header.map(String), rows), filename);
