import { describe, it, expect } from "vitest";
import { buildApp } from "../src/app.ts";
import { openDb, createDoc, deleteExpired, bumpDaily, getDailyStats } from "../src/db.ts";
import { formatStats } from "../src/stats.ts";
import { hashToken, toB64url, randomBytes } from "@hush/envelope";

const b = () => toB64url(randomBytes(24));
const EDIT = "edit-token-value";
const DAY1 = Date.UTC(2026, 11, 3, 23, 59);
const DAY2 = Date.UTC(2026, 11, 4, 0, 1);

describe("daily stats: db", () => {
  it("counts per UTC day, starting from zero", () => {
    const db = openDb(":memory:");
    expect(getDailyStats(db)).toEqual([]);
    bumpDaily(db, "docs_created", DAY1);
    bumpDaily(db, "docs_created", DAY1);
    bumpDaily(db, "doc_views", DAY1);
    bumpDaily(db, "doc_views", DAY2);
    expect(getDailyStats(db)).toEqual([
      { day: "2026-12-03", docsCreated: 2, docViews: 1 },
      { day: "2026-12-04", docsCreated: 0, docViews: 1 },
    ]);
  });
  it("survives the expiry sweep", () => {
    const db = openDb(":memory:");
    createDoc(db, {
      id: "old", snapshot: Buffer.from([1]), wrappedKey: Buffer.from([2]), kdfSalt: Buffer.from([3]),
      editTokenHash: "aa".repeat(32), expiresAt: 1000, maxViews: null,
    });
    bumpDaily(db, "docs_created", DAY1);
    deleteExpired(db, Date.now());
    expect(getDailyStats(db)).toEqual([{ day: "2026-12-03", docsCreated: 1, docViews: 0 }]);
  });
  it("stores nothing but the day and the two counts", () => {
    const db = openDb(":memory:");
    const cols = (db.prepare("PRAGMA table_info(daily_stats)").all() as { name: string }[]).map((c) => c.name);
    expect(cols.sort()).toEqual(["day", "doc_views", "docs_created"]);
  });
});

describe("daily stats: api", () => {
  async function create(app: ReturnType<typeof buildApp>, over: Record<string, unknown> = {}) {
    return app.inject({
      method: "POST", url: "/api/docs",
      payload: { snapshot: b(), wrappedKey: b(), kdfSalt: b(), editTokenHash: await hashToken(EDIT), ...over },
    });
  }

  it("a successful create counts one document", async () => {
    const db = openDb(":memory:");
    const app = buildApp(db);
    expect((await create(app)).statusCode).toBe(201);
    const [row] = getDailyStats(db);
    expect(row.docsCreated).toBe(1);
    expect(row.docViews).toBe(0);
  });
  it("a rejected create counts nothing", async () => {
    const db = openDb(":memory:");
    const app = buildApp(db);
    expect((await create(app, { snapshot: "" })).statusCode).toBe(400);
    expect(getDailyStats(db)).toEqual([]);
  });
  it("a reader's fetch counts a view; the editor's fetch and a 404 do not", async () => {
    const db = openDb(":memory:");
    const app = buildApp(db);
    const { id } = (await create(app)).json();
    await app.inject({ method: "GET", url: `/api/docs/${id}` });
    await app.inject({ method: "GET", url: `/api/docs/${id}`, headers: { "x-edit-token": EDIT } });
    await app.inject({ method: "GET", url: "/api/docs/AAAAAAAAAAAAAAAAAAAAAA" });
    expect(getDailyStats(db)[0].docViews).toBe(1);
  });
});

describe("daily stats: report", () => {
  it("prints one line per day with totals", () => {
    const out = formatStats([
      { day: "2026-12-03", docsCreated: 2, docViews: 5 },
      { day: "2026-12-04", docsCreated: 1, docViews: 0 },
    ]);
    expect(out).toBe(
      "day         created  views\n" +
      "2026-12-03        2      5\n" +
      "2026-12-04        1      0\n" +
      "total             3      5\n",
    );
  });
  it("says so when there is nothing yet", () => {
    expect(formatStats([])).toBe("no usage recorded yet\n");
  });
});
