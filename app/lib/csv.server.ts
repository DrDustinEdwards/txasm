// A cell for a spreadsheet: quoted, and a leading = + - @ is disarmed so a typed-in name cannot run as a formula.
const cell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};

/** Rows as a CSV file to download, the first row its headings. Never cached: it holds people's details. */
export function csvResponse(filename: string, lines: unknown[][]): Response {
  return new Response(lines.map((line) => line.map(cell).join(",")).join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
