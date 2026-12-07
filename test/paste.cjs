const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const axPaste = require("../validate.js");

const plan = (symbol = "ES", date = "2026-12-17", time = "09:00") =>
  `===PINE_LEVELS===\nSYMBOL:${symbol}\nDATE:${date}\nTIME:${time} HKT\nBIAS:中性\nPLAN_C:RANGE|low:100|high:200\n===END===\n`;
const chain = "OPT_EXP: 2026-12-18\nOPT_CONTRACT: ESZ2026\nOPT_CHAIN: 100|3|4.25%|4|4%\n";

test("validates normalized blocks, HKT, and optional chain data", () => {
  const now = Date.parse("2026-12-18T14:29:59Z");
  const dated = plan() + "OPT_DATE: 2026-12-18\n";
  assert.equal(axPaste.validatePlan("\uFEFF" + dated.replace(/\n/g, "\r\n"), "ES", now), dated);
  assert.equal(axPaste.validatePlan(plan() + chain, "ES", now), plan() + chain);
  assert.throws(() => axPaste.validatePlan(plan() + chain, "ES", now + 1000), /expiry .* has passed/);
  assert.throws(() => axPaste.validatePlan(plan("NQ"), "ES", now), /ES plan/);
  assert.throws(() => axPaste.validatePlan(plan().replace("===END===", ""), "ES", now), /complete PINE_LEVELS/);
  assert.throws(() => axPaste.validatePlan(plan().replace("|high:200", ""), "ES", now), /numeric low/);
  assert.throws(() => axPaste.validatePlan(plan() + chain.replace("ESZ", "NQZ"), "ES", now), /ES futures/);
  assert.throws(() => axPaste.validatePlan(plan() + chain.replace("4.25%", "0%"), "ES", now), /positive percentage/);
  assert.throws(() => axPaste.validatePlan(plan() + "OPT_CHAIN:\n", "ES", now), /valid OPT_EXP/);
  const hkt = Date.parse("2026-12-17T00:55:00Z");
  assert.equal(axPaste.validatePlan(plan(), "ES", hkt), plan());
  assert.throws(() => axPaste.validatePlan(plan("ES", "2026-12-17", "09:00:01"), "ES", hkt), /future/);
  for (const [expiry, cutoff] of [["2026-07-06", "20:00"], ["2026-12-17", "21:00"]]) {
    const block = plan("ES", "2020-12-07") + chain.replace("2026-12-18", expiry);
    const epoch = Date.parse(`${expiry}T${cutoff}:00Z`);
    assert.equal(axPaste.validatePlan(block, "ES", epoch - 1), block);
    assert.throws(() => axPaste.validatePlan(block, "ES", epoch), /expiry .* has passed/);
  }
});

test("reads both files without credentials and saves only the selected file with its SHA", async () => {
  const calls = [], events = {};
  const elements = new Map();
  const node = (id) => {
    if (!elements.has(id)) elements.set(id, {
      value: "", disabled: true, addEventListener: (event, listener) => { events[id + event] = listener; }
    });
    return elements.get(id);
  };
  const body = plan("ES", "2020-12-07");
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../paste.js"), "utf8"), {
    axPaste, TextEncoder, TextDecoder, atob, btoa, document: { getElementById: node },
    addEventListener: (event, listener) => { events[event] = listener; },
    fetch: async (url, options) => {
      calls.push({ url, options });
      const file = { type: "file", encoding: "base64", sha: "first-sha",
        content: url.includes("/es.txt") ? Buffer.from(body).toString("base64") : "" };
      return { ok: true, json: async () => options.method === "PUT" ? { content: { sha: "next-sha" } } : file };
    }
  });
  await new Promise(setImmediate);
  assert.deepEqual(calls.map(({ url }) => url.split("/").at(-1)), ["es.txt?ref=main", "nq.txt?ref=main"]);
  assert.ok(calls.every(({ options }) => options.credentials === "omit" && !options.headers.Authorization));
  assert.equal(node("es-plan").value, body);
  assert.match(node("es-time").textContent, /09:00:00 HKT/);
  node("token").value = "test-only-token";
  node("es-plan").value = "\uFEFF" + body.replace(/\n/g, "\r\n");
  await events["es-saveclick"]();
  const { url, options } = calls[2];
  assert.match(url, /^https:\/\/api\.github\.com\/repos\/gaperland\/aftn-esnq-plans\/contents\/data\/desk_paste\/es\.txt$/);
  assert.equal(options.method, "PUT");
  assert.equal(options.headers.Authorization, "Bearer test-only-token");
  const save = JSON.parse(options.body);
  assert.equal(save.branch, "main");
  assert.equal(save.sha, "first-sha");
  assert.equal(Buffer.from(save.content, "base64").toString("utf8"), body);
  await events["es-saveclick"]();
  assert.equal(JSON.parse(calls[3].options.body).sha, "next-sha");
  events.pagehide();
  assert.equal(node("token").value, "");
});
