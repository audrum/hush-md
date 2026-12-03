// Prints the usage counter. Read-only; run inside the Fly machine:
//   fly ssh console -a hush-md -C "node_modules/.bin/tsx packages/server/src/stats.ts"
import Database from "better-sqlite3";
import { getDailyStats, type DailyStat } from "./db.ts";

export function formatStats(rows: DailyStat[]): string {
  if (rows.length === 0) return "no usage recorded yet\n";
  const line = (a: string, c: number | string, v: number | string) =>
    `${a.padEnd(10)}${String(c).padStart(9)}${String(v).padStart(7)}\n`;
  let out = line("day", "created", "views");
  for (const r of rows) out += line(r.day, r.docsCreated, r.docViews);
  const sum = (k: "docsCreated" | "docViews") => rows.reduce((n, r) => n + r[k], 0);
  return out + line("total", sum("docsCreated"), sum("docViews"));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = new Database(`${process.env.DATA_DIR ?? "./data"}/hush.db`, { readonly: true, fileMustExist: true });
  process.stdout.write(formatStats(getDailyStats(db)));
  db.close();
}
