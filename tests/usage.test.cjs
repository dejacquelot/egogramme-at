const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto").webcrypto;
const ts = require("typescript");
const root = path.resolve(__dirname, "../src/lib");

function setup(admin) {
  class Storage {
    getItem(k) {
      return Object.hasOwn(this, k) ? this[k] : null;
    }
    setItem(k, v) {
      this[k] = String(v);
    }
    removeItem(k) {
      delete this[k];
    }
  }
  const requests = [];
  const context = vm.createContext({
    Response,
    Request,
    URL,
    crypto,
    TextEncoder,
    performance,
    console,
    setTimeout,
    clearTimeout,
    Event,
    navigator: { doNotTrack: "0" },
    location: { hostname: "localhost", pathname: "/" },
    window: { dispatchEvent() {} },
    localStorage: new Storage(),
    sessionStorage: new Storage(),
    fetch: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return { ok: true };
    },
  });
  const cache = new Map();
  function load(name) {
    const file = path.resolve(root, name.endsWith(".ts") ? name : `${name}.ts`);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const requireMock = (dep) =>
      dep === "@tanstack/react-router"
        ? { createFileRoute: () => (config) => config }
        : dep === "@/integrations/supabase/client.server"
          ? { supabaseAdmin: admin }
          : dep.startsWith("@/lib/")
            ? load(dep.slice(6))
            : dep === "@/integrations/supabase/client"
              ? { supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }
              : dep.startsWith(".")
                ? load(dep)
                : require(dep);
    vm.runInContext(`(function(require,module,exports){${code}\n})`, context)(
      requireMock,
      module,
      module.exports,
    );
    return module.exports;
  }
  return { load, context, requests, events: () => requests.flat() };
}
const s = setup();
const { usageEventSchema, DAY } = s.load("usage-schema");
const { aggregateUsage } = s.load("usage-aggregate");
function event(kind, created_at, meta = {}) {
  return {
    id: crypto.randomUUID(),
    version: 2,
    navigation_id: crypto.randomUUID(),
    kind,
    page: "solo",
    internal: false,
    audience: "public",
    origin: "solo",
    created_at,
    journey_id: crypto.randomUUID(),
    participants: null,
    block: null,
    report_id: null,
    report_kind: null,
    attempt_id: null,
    duration_ms: null,
    format: null,
    ...meta,
  };
}
test("strict payloads reject personal data, invalid kinds and inconsistent metadata", () => {
  const { created_at, audience, ...valid } = event("started", "", { participants: 1 });
  assert.equal(usageEventSchema.safeParse(valid).success, true);
  for (const invalid of [
    { ...valid, answers: [true] },
    { ...valid, score: 8 },
    { ...valid, name: "name" },
    { ...valid, kind: "page_view" },
    { ...valid, participants: 0 },
    { ...valid, block: 1 },
  ])
    assert.equal(usageEventSchema.safeParse(invalid).success, false);
});
test("tracking by default, opt-out, idempotent progress, restoration and reset", async () => {
  const env = setup(),
    c = env.load("usage-client");
  env.context.navigator.doNotTrack = "1";
  c.usageEmit("page_view");
  await c.flushUsage();
  assert.equal(env.events().length, 1);
  c.setUsageChoice(false);
  c.usageProgress("solo", 60);
  await c.flushUsage();
  assert.equal(env.events().length, 1);
  c.setUsageChoice(true);
  env.context.navigator.doNotTrack = "0";
  c.usageProgress("solo", 10);
  c.usageProgress("solo", 10);
  c.usageRestore("solo", 10);
  c.usageProgress("solo", 60);
  await c.flushUsage();
  assert.equal(env.events().filter((e) => e.kind === "started").length, 1);
  assert.equal(env.events().filter((e) => e.kind === "block_completed").length, 6);
  assert.equal(env.events().filter((e) => e.kind === "test_completed").length, 1);
  const first = env.events().find((e) => e.kind === "started").journey_id;
  c.usageReset("solo");
  c.usageProgress("solo", 0);
  await c.flushUsage();
  assert.notEqual(env.events().at(-1).journey_id, first);
  c.usageRestore("duo", 20);
  c.usageProgress("duo", 30, 2);
  await c.flushUsage();
  const duo = env.events().filter((e) => e.origin === "duo");
  assert.deepEqual(
    duo.map((e) => e.kind),
    ["resumed", "block_completed"],
  );
  assert.equal(duo[1].block, 3);
  assert.ok(env.events().every((e) => usageEventSchema.safeParse(e).success));
  c.setUsageChoice(false);
  c.usageEmit("page_view");
  await c.flushUsage();
  assert.equal(env.context.localStorage.getItem("egogramme_usage_v2_journey_solo"), null);
});
test("retries reuse identical event IDs", async () => {
  const env = setup(),
    c = env.load("usage-client"),
    attempts = [];
  c.setUsageChoice(true);
  env.context.fetch = async (_url, options) => {
    attempts.push(JSON.parse(options.body));
    if (attempts.length === 1) throw new Error("network");
    return { ok: true };
  };
  c.usageEmit("page_view");
  await c.flushUsage();
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0], attempts[1]);
});

test("account synchronization and a new unsaved notebook do not invent past progress", async () => {
  const env = setup(),
    c = env.load("usage-client");
  c.setUsageChoice(true);
  c.usageProgress("solo", 0);
  c.usageRestore("solo", 40, true);
  c.usageProgress("solo", 41);
  await c.flushUsage();
  assert.equal(env.events().filter((e) => e.kind === "block_completed").length, 0);
  c.usageReset("orientation");
  c.usageRestore("orientation", 20);
  c.usageProgress("orientation", 21);
  await c.flushUsage();
  assert.equal(env.events().at(-1).kind, "resumed");
});
test("exports distinguish repeat actions from known reports and preserve provenance", async () => {
  const env = setup(),
    c = env.load("usage-client");
  c.setUsageChoice(true);
  c.usageProgress("equipe", 60, 3);
  const report = c.newUsageReport("equipe", "collective");
  await c.rememberUsageReport("private report", report);
  await c.usageDownload("private report", "collective", "pdf");
  await c.usageDownload("private report", "collective", "pdf");
  c.usageStoredDownload(
    `https://storage.test/team/v2-equipe-collective-${report.report_id}/j-${report.journey_id}/private.pdf`,
    "collective",
    "png",
  );
  c.usageStoredDownload("https://storage.test/old/private.pdf", "individual", "pdf");
  await c.flushUsage();
  const rows = env
    .events()
    .map((e) => ({ ...e, created_at: new Date().toISOString(), audience: "internal" }));
  const metrics = aggregateUsage(rows, 0, Date.now() + 1000);
  assert.equal(metrics.summary.pdf, 3);
  assert.equal(metrics.identifiedReportsDownloaded, 1);
  assert.equal(metrics.unidentifiedDownloads, 1);
  assert.equal(
    env.events().find((e) => e.kind === "download" && e.format === "png").journey_id,
    report.journey_id,
  );
  assert.ok(!JSON.stringify(env.events()).includes("private"));
});
test("cohorts exclude immature starts, do not backfill resumes, and respect snapshot boundaries", () => {
  const until = Date.parse("2026-11-27T12:00:00Z"),
    since = until - 30 * DAY;
  const start = event("started", new Date(until - 10 * DAY).toISOString(), {
    participants: 3,
    origin: "equipe",
  });
  const done = event("test_completed", new Date(until - 8 * DAY).toISOString(), {
    journey_id: start.journey_id,
    origin: "equipe",
  });
  const recent = event("started", new Date(until - DAY).toISOString(), { participants: 1 });
  const resumed = event("resumed", new Date(until - DAY).toISOString(), {
    participants: 2,
    origin: "duo",
  });
  const future = event("started", new Date(until).toISOString(), { participants: 1 });
  const stats = aggregateUsage([start, start, done, recent, resumed, future], since, until);
  assert.equal(stats.summary.starts, 2);
  const equipe = stats.journeys.find((j) => j.origin === "equipe");
  assert.equal(equipe.participants, 3);
  assert.equal(equipe.rate, 1);
  assert.equal(stats.journeys.find((j) => j.origin === "solo").rate, null);
  assert.equal(stats.journeys.find((j) => j.origin === "solo").pendingCohort, 1);
  assert.equal(stats.journeys.find((j) => j.origin === "duo").starts, 0);
  const previous = aggregateUsage([start, done], since, until - 9 * DAY);
  assert.equal(previous.summary.completed, 0);
});
test("timeline buckets by Paris day, hour and minute and splits journeys", () => {
  const { bucketTimeline } = s.load("usage-timeline");
  const until = Date.parse("2026-12-02T12:00:00Z"),
    since = until - 7 * DAY;
  const lateParis = event("started", "2026-11-30T23:30:00Z", { origin: "duo" });
  const view = event("page_view", "2026-11-30T10:00:00Z", { page: "duo", origin: "duo" });
  const view2 = event("page_view", "2026-11-30T10:00:40Z", {
    page: "duo",
    origin: "duo",
    navigation_id: view.navigation_id,
  });
  const pdf = event("download", "2026-11-30T10:05:00Z", { format: "pdf", origin: "solo" });
  const stats = aggregateUsage([lateParis, view, view2, pdf], since, until);
  assert.equal(stats.summary.downloads, 1);
  const days = bucketTimeline(stats.timeline, "all", since, until, "day");
  assert.equal(days.length, 8);
  const day = (iso) => days.find((d) => d.t === Date.parse(iso));
  assert.equal(day("2026-11-29T23:00:00Z").sessions, 1);
  assert.equal(day("2026-11-29T23:00:00Z").starts, 0);
  assert.equal(day("2026-11-30T23:00:00Z").starts, 1);
  const from = Date.parse("2026-11-30T09:58:00Z"),
    to = Date.parse("2026-11-30T10:06:00Z");
  const minutes = bucketTimeline(stats.timeline, "duo", from, to, "minute");
  assert.equal(minutes.length, 8);
  assert.equal(minutes[2].sessions, 1);
  assert.equal(minutes[7].downloads, 0);
  assert.equal(bucketTimeline(stats.timeline, "solo", from, to, "minute")[7].downloads, 1);
  assert.equal(bucketTimeline(stats.timeline, "all", from, to, "hour")[1].sessions, 1);
});
test("AI correlates attempts and excludes outcomes beyond the snapshot", () => {
  const request = event("ai_requested", "2026-11-01T12:00:00Z", {
    attempt_id: crypto.randomUUID(),
    report_id: crypto.randomUUID(),
    report_kind: "individual",
  });
  const outcome = {
    ...request,
    id: crypto.randomUUID(),
    kind: "ai_completed",
    created_at: "2026-11-01T12:01:00Z",
    duration_ms: 60000,
  };
  const before = aggregateUsage(
    [request, outcome],
    Date.parse("2026-11-01"),
    Date.parse("2026-11-01T12:00:30Z"),
  );
  assert.equal(before.ai[0].pending, 1);
  assert.equal(before.ai[0].completed, 0);
  const after = aggregateUsage(
    [request, outcome],
    Date.parse("2026-11-01"),
    Date.parse("2026-11-02"),
  );
  assert.equal(after.ai[0].completed, 1);
  assert.equal(after.ai[0].medianMs, 60000);
});
test("pagination retrieves all rows and exposes failures", async () => {
  const { readStatsPages } = s.load("stats-pagination");
  let calls = 0;
  const result = await readStatsPages(async (from) => {
    calls++;
    return { data: from === 0 ? Array(1000).fill(1) : [2], error: null };
  });
  assert.equal(result.data.length, 1001);
  assert.equal(calls, 2);
  await assert.rejects(
    readStatsPages(async () => ({ data: null, error: new Error("offline") })),
    /offline/,
  );
});

test("ingestion validates, classifies admin server-side and keeps retries idempotent", async () => {
  const rows = new Map();
  let email = "dejacquelot@gmail.com";
  const env = setup({
    auth: {
      getUser: async () => ({
        data: { user: { email, email_confirmed_at: "2026-01-01" } },
        error: null,
      }),
    },
    from: (name) => {
      assert.equal(name, "usage_events");
      return {
        upsert: async (batch, options) => {
          assert.equal(options.ignoreDuplicates, true);
          for (const e of batch) if (!rows.has(e.id)) rows.set(e.id, e);
          return { error: null };
        },
      };
    },
  });
  const handler = env.load("../routes/api/public/usage").Route.server.handlers.POST;
  const { audience, created_at, ...valid } = event("started", "", { participants: 1 });
  const post = (body, token = true) =>
    handler({
      request: new Request("https://site.test/api/public/usage", {
        method: "POST",
        headers: token ? { Authorization: "Bearer test" } : {},
        body: JSON.stringify(body),
      }),
    });
  assert.equal((await post([{ ...valid, name: "synthetic" }])).status, 400);
  assert.equal((await post([valid])).status, 204);
  assert.equal((await post([valid])).status, 204);
  assert.equal(rows.size, 1);
  assert.equal(rows.get(valid.id).audience, "internal");
  assert.equal("created_at" in rows.get(valid.id), false);
  email = "public@example.test";
  const other = { ...valid, id: crypto.randomUUID() };
  assert.equal((await post([other])).status, 204);
  assert.equal(rows.get(other.id).audience, "public");
});

test("new admin API refuses unauthenticated and non-admin reads", async () => {
  let reads = 0;
  const env = setup({
    auth: {
      getUser: async () => ({
        data: { user: { email: "public@example.test", email_confirmed_at: "2026-01-01" } },
        error: null,
      }),
    },
    from: () => {
      reads++;
      throw new Error("Unexpected read");
    },
  });
  const handler = env.load("../routes/api/admin/usage").Route.server.handlers.GET;
  const get = (token) =>
    handler({
      request: new Request("https://site.test/api/admin/usage", {
        headers: token ? { Authorization: "Bearer test" } : {},
      }),
    });
  assert.equal((await get(false)).status, 401);
  assert.equal((await get(true)).status, 403);
  assert.equal(reads, 0);
});
