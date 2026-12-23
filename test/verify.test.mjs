import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { validateAgentManifest, validateNetworkGraph } from "../runtime/validator.js";
import { createHarborStore, createSiteActions } from "../site-actions.js";
import { OpenAgenticRuntime, resolveProvider } from "../runtime/index.js";
import { detectProviderFromKey, chooseProvider } from "../runtime/providers.js";
import { website_get_available_tugs } from "../peer-tugboat/site-actions.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const manifest = readJson("agent-manifest.json");
const network = readJson("bayouport_dispatch.network.json");
const peerManifest = readJson("peer-tugboat/agent-manifest.json");
const LIVE_PEER_BASE = "https://bayouport-agentic-dispatch.vercel.app/peer-tugboat/";
const LIVE_PEER_NETWORK_URL = `${LIVE_PEER_BASE}bayou_tug_fleet`;
const peerNetwork = readJson("peer-tugboat/bayou_tug_fleet.network.json");
const links = readJson("links.json");

// Local CORS static server (same headers as vercel.json / _headers).
function startServer() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };
  const server = http.createServer((req, res) => {
    const cors = { "Access-Control-Allow-Origin": "*" };
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file = path.join(ROOT, p);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404, cors); res.end("nope"); return; }
    res.writeHead(200, { ...cors, "Content-Type": types[path.extname(file)] || "application/octet-stream" });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}

function recordingFetch(log) {
  return async (url, init = {}) => {
    log.push({ url: String(url), method: init.method || "GET", headers: init.headers || {}, credentials: init.credentials, body: init.body });
    return fetch(url, init);
  };
}

test("Primary site manifest & network graph pass the built-in structural self-check", () => {
  assert.equal(validateAgentManifest(manifest).passed, true);
  assert.equal(validateNetworkGraph(manifest, network).passed, true);
});

test("Peer site manifest & network graph pass the built-in structural self-check", () => {
  assert.equal(validateAgentManifest(peerManifest).passed, true);
  assert.equal(validateNetworkGraph(peerManifest, peerNetwork).passed, true);
});

test("Spec files: links.json has version + networks map binding bayou_tug_fleet; every agent has function.description", () => {
  assert.equal(typeof links.version, "number");
  assert.equal(typeof links.networks.bayouport_dispatch.bayou_tug_fleet, "string");
  const broker = network.tools.find((t) => t.name === "peer_tugboat_broker");
  assert.deepEqual(broker.tools, ["bayou_tug_fleet"]);
  assert.ok(network.link_slots && Object.hasOwn(network.link_slots, "bayou_tug_fleet"));
  for (const n of [network, peerNetwork]) {
    for (const a of n.tools.filter((t) => !t.toolbox && !t.class)) {
      assert.ok(a.function && typeof a.function.description === "string" && a.function.description.length > 0, `${a.name} lacks function.description`);
    }
  }
  assert.ok(peerNetwork.tools.find((t) => t.name === "tug_dispatcher").tools.includes("website_get_available_tugs"));
  for (const f of ["peer-tugboat/index.html", "peer-tugboat/fleet.json", "peer-tugboat/site-actions.js", "vercel.json", "_headers"]) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `missing ${f}`);
  }
  assert.match(fs.readFileSync(path.join(ROOT, "_headers"), "utf8"), /Access-Control-Allow-Origin: \*/);
  assert.equal(readJson("vercel.json").headers[0].headers[0].value, "*");
});

test("Consent-before-mutation: berth board is unchanged while the consent card is pending; peer is read only after approval", async () => {
  const { server, base } = await startServer();
  try {
    const store = createHarborStore();
    const actions = createSiteActions(store);
    const log = [];
    let statusWhilePending = null;
    let peerRequestsBeforeAnswer = null;
    const runtime = new OpenAgenticRuntime({
      manifest, network, siteActions: actions, siteBase: base, fetchImpl: recordingFetch(log),
      requestPeerConsent: async (req) => {
        statusWhilePending = store.berths.map((b) => b.status);
        peerRequestsBeforeAnswer = log.filter((r) => r.url.includes("/peer-tugboat/") || r.url.endsWith("/links.json")).length;
        assert.equal(req.forwardsKeys, false);
        assert.equal(req.forwardsSlyData, false);
        return true;
      }
    });
    const res = await runtime.runDispatchScenario({ vesselName: "MV Atchafalaya Pride", draftFt: 20 });
    assert.deepEqual(statusWhilePending, ["OPEN", "OCCUPIED", "OPEN"], "no berth may change before the visitor answers");
    assert.equal(peerRequestsBeforeAnswer, 0, "no links.json or peer request before consent");
    assert.equal(res.ok, true);
    assert.equal(res.mode, "deterministic-local");
    assert.equal(res.assigned.berth.id, "BERTH-A1");
    assert.equal(store.berths[0].status, "ASSIGNED");
    assert.equal(res.receipt.sha256.length, 64);
    // Real section 3.2 chain, in order
    const urls = log.map((r) => r.url.replace(base, "/"));
    assert.equal(links.networks.bayouport_dispatch.bayou_tug_fleet, LIVE_PEER_NETWORK_URL, "links.json binds the full published https peer network URL");
    assert.deepEqual(urls, ["/links.json", `${LIVE_PEER_BASE}agent-manifest.json`, `${LIVE_PEER_BASE}bayou_tug_fleet.network.json`, `${LIVE_PEER_BASE}fleet.json`]);
    assert.equal(res.tugResult.source, "peer-site");
    assert.equal(res.tugResult.assignedTug, "TUG Teche Titan (4,200 HP)");
    assert.equal(res.tugResult.etaMinutes, 14);
    for (const r of log) {
      assert.equal(r.credentials, "omit");
      assert.equal(Object.keys(r.headers).length, 0, "peer requests carry no headers (no Authorization)");
    }
  } finally { server.close(); }
});

test("Decline: no request reaches links.json or the peer site; local berth is still assigned after the answer", async () => {
  const { server, base } = await startServer();
  try {
    const store = createHarborStore();
    const log = [];
    let pending = null;
    const runtime = new OpenAgenticRuntime({
      manifest, network, siteActions: createSiteActions(store), siteBase: base, fetchImpl: recordingFetch(log),
      requestPeerConsent: async () => { pending = store.berths[1 - 1].status; return false; }
    });
    const res = await runtime.runDispatchScenario({ vesselName: "MV Vermilion", draftFt: 15 });
    assert.equal(pending, "OPEN");
    assert.equal(log.length, 0);
    assert.equal(res.ok, true);
    assert.equal(res.consent, "declined");
    assert.match(res.tugResult.assignedTug, /declined/i);
    assert.equal(store.berths[0].status, "ASSIGNED");
  } finally { server.close(); }
});

test("Compliance auditor blocks hazmat vessel safely before any consent or berth mutation", async () => {
  const store = createHarborStore();
  let asked = false;
  const runtime = new OpenAgenticRuntime({ manifest, network, siteActions: createSiteActions(store), requestPeerConsent: async () => { asked = true; return true; } });
  const res = await runtime.runDispatchScenario({ vesselName: "MV ChemTank", draftFt: 15, hazmat: true });
  assert.equal(res.ok, false);
  assert.equal(asked, false);
  assert.equal(store.berths[0].status, "OPEN");
});

test("Peer exact-name rule: a links.json binding to a network the peer manifest does not list fails closed", async () => {
  const { server, base } = await startServer();
  try {
    const fake = async (url, init) => {
      if (String(url).endsWith("/links.json")) return new Response(JSON.stringify({ version: 1, networks: { bayouport_dispatch: { bayou_tug_fleet: "./peer-tugboat/not_a_network" } } }), { status: 200 });
      return fetch(url, init);
    };
    const store = createHarborStore();
    const runtime = new OpenAgenticRuntime({ manifest, network, siteActions: createSiteActions(store), siteBase: base, fetchImpl: fake, requestPeerConsent: async () => true });
    const res = await runtime.runDispatchScenario({ vesselName: "MV Test", draftFt: 15 });
    assert.equal(res.tugResult.source, "peer-error");
    assert.match(res.tugResult.assignedTug, /no network named exactly/);
  } finally { server.close(); }
});

test("BYOK: a real POST to the provider's OpenAI-compatible /chat/completions carries agent instructions; tool calls run with consent before assignment", async () => {
  const { server, base } = await startServer();
  try {
    const store = createHarborStore();
    const calls = [];
    const modelScript = [
      { tool_calls: [{ id: "c1", type: "function", function: { name: "website_check_clearance", arguments: JSON.stringify({ vesselName: "MV Bayou Star", draftFt: 18 }) } }] },
      { tool_calls: [{ id: "c2", type: "function", function: { name: "bayou_tug_fleet", arguments: "{}" } }] },
      { tool_calls: [{ id: "c3", type: "function", function: { name: "website_assign_berth", arguments: JSON.stringify({ berthId: "BERTH-A1", vesselName: "MV Bayou Star" }) } }] },
      { tool_calls: [{ id: "c4", type: "function", function: { name: "website_seal_dispatch_receipt", arguments: JSON.stringify({ vesselName: "MV Bayou Star", berthId: "BERTH-A1" }) } }] },
      { content: "MV Bayou Star is cleared and assigned to BERTH-A1 with TUG Teche Titan escorting." }
    ];
    let step = 0;
    const statusAtConsent = [];
    const mockFetch = async (url, init = {}) => {
      const u = String(url);
      if (u.startsWith(base) || u.startsWith(LIVE_PEER_BASE)) { calls.push({ url: u, kind: "site" }); return fetch(url, init); }
      calls.push({ url: u, kind: "model", init });
      const msg = modelScript[Math.min(step++, modelScript.length - 1)];
      return new Response(JSON.stringify({ model: "mock-model", choices: [{ message: { role: "assistant", ...msg } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const runtime = new OpenAgenticRuntime({
      manifest, network, siteActions: createSiteActions(store), siteBase: base, fetchImpl: mockFetch,
      requestPeerConsent: async () => { statusAtConsent.push(store.berths[0].status); return true; }
    });
    const res = await runtime.runDispatchScenario({ vesselName: "MV Bayou Star", draftFt: 18, byok: { provider: "openrouter", apiKey: "sk-or-test-not-real" } });
    const modelCalls = calls.filter((c) => c.kind === "model");
    assert.ok(modelCalls.length >= 5, `expected model calls, got ${modelCalls.length}`);
    assert.equal(modelCalls[0].url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(modelCalls[0].init.method, "POST");
    assert.equal(modelCalls[0].init.headers.Authorization, "Bearer sk-or-test-not-real");
    const body = JSON.parse(modelCalls[0].init.body);
    assert.match(body.messages[0].content, /harbor coordinator for BayouPort/);
    assert.ok(body.tools.some((t) => t.function.name === "website_assign_berth"));
    assert.deepEqual(statusAtConsent, ["OPEN"]);
    assert.equal(res.mode, "byok:openrouter");
    assert.equal(res.ok, true);
    assert.equal(res.assigned.berth.id, "BERTH-A1");
    assert.equal(res.tugResult.source, "peer-site");
    assert.equal(res.receipt.sha256.length, 64);
    assert.match(res.model.finalText, /BERTH-A1/);
    assert.ok(!JSON.stringify(res).includes("sk-or-test-not-real"), "key must never appear in output");
    // peer requests never carry the key
    for (const c of calls.filter((c) => c.kind === "site")) assert.ok(!c.url.includes("sk-or"));
  } finally { server.close(); }
});

test("BYOK provider routing: Otari, OpenAI, custom endpoint; key prefix picks provider when none chosen", () => {
  assert.equal(resolveProvider({ provider: "mozilla-otari", apiKey: "k" }).baseUrl, "https://api.otari.ai/api/v1");
  assert.equal(resolveProvider({ provider: "openai", apiKey: "k" }).baseUrl, "https://api.openai.com/v1");
  assert.equal(resolveProvider({ provider: "custom-openai-compatible", apiKey: "k", baseUrl: "https://llm.example.com/v1/" }).baseUrl, "https://llm.example.com/v1");
  assert.equal(resolveProvider({ provider: "deterministic-local", apiKey: "sk-or-x" }).provider, "openrouter");
  assert.equal(resolveProvider(null), null);
  assert.equal(resolveProvider({ provider: "openai", apiKey: "" }), null);
});

test("BYOK model error is reported honestly and never leaks the key", async () => {
  const store = createHarborStore();
  const runtime = new OpenAgenticRuntime({
    manifest, network, siteActions: createSiteActions(store), siteBase: "http://127.0.0.1:9/",
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 401 }),
    requestPeerConsent: async () => false
  });
  const res = await runtime.runDispatchScenario({ vesselName: "MV Err", draftFt: 15, byok: { provider: "openai", apiKey: "sk-bad-secret" } });
  assert.equal(res.mode, "byok:openai");
  assert.match(res.model.error, /Invalid API key/);
  assert.ok(!JSON.stringify(res).includes("sk-bad-secret"));
});

test("Peer site action website_get_available_tugs reads fleet.json", async () => {
  const { server, base } = await startServer();
  try {
    const r = await website_get_available_tugs({ baseUrl: base + "peer-tugboat/" });
    assert.equal(r.ok, true);
    assert.equal(r.tugs.length, 3);
    assert.equal(r.available.length, 2);
  } finally { server.close(); }
});

test("XSS-safe rendering: renderBerths builds DOM nodes with textContent and never uses innerHTML", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const fn = html.slice(html.indexOf("function renderBerths()"), html.indexOf("renderBerths();"));
  assert.ok(fn.length > 50);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(fn), "renderBerths must not use innerHTML");
  assert.match(fn, /textContent/);
  assert.match(fn, /document\.createElement\("tr"\)/);
  assert.ok(!/innerHTML/.test(html), "index.html must not use innerHTML anywhere");
  assert.ok(!/innerHTML/.test(fs.readFileSync(path.join(ROOT, "peer-tugboat/index.html"), "utf8")));
});

test("Brand: no green anywhere; RESILIENCE wordmark with AGENTIC SOLUTIONS; honest badges", () => {
  const files = ["index.html", "peer-tugboat/index.html"];
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.ok(!/#34d399|\bgreen\b|#22c55e|#10b981|#4caf50|#16a34a|#00ff00/i.test(s), `${f} contains green`);
    assert.match(s, /class="wm-top">RESILIENCE</);
    assert.match(s, /class="wm-sub">AGENTIC SOLUTIONS</);
    assert.match(s, /#00E0FF/i);
  }
  const idx = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(!/MVP Profile 0\.3 Compliant/.test(idx));
  assert.match(idx, /white-space:\s*nowrap/);
  const dev = fs.readFileSync(path.join(ROOT, "DEVPOST_SUBMISSION.md"), "utf8");
  assert.ok(!/passing all manifest and network graph rules/.test(dev));
});

test("Legacy OpenAI sk- key routes to OpenAI (not Otari) on both main and peer routing logic", () => {
  assert.equal(detectProviderFromKey("sk-abc123legacy"), "openai");
  assert.equal(detectProviderFromKey("sk-proj-abc123"), "openai");
  assert.equal(detectProviderFromKey("sk-or-abc123"), "openrouter");
  assert.equal(detectProviderFromKey("otk_abc123"), "mozilla-otari");
  for (const sel of [undefined, "deterministic-local", "auto"]) {
    const r = resolveProvider({ provider: sel, apiKey: "sk-abc123legacy" });
    assert.equal(r.provider, "openai");
    assert.equal(r.baseUrl, "https://api.openai.com/v1");
  }
  assert.equal(resolveProvider({ provider: "deterministic-local", apiKey: "otk_abc" }).baseUrl, "https://api.otari.ai/api/v1");
  assert.equal(resolveProvider({ provider: "deterministic-local", apiKey: "sk-or-abc" }).baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(resolveProvider({ provider: "mozilla-otari", apiKey: "sk-abc123legacy" }).provider, "mozilla-otari");
  const peer = fs.readFileSync(path.join(ROOT, "peer-tugboat/index.html"), "utf8");
  assert.match(peer, /import \{ PROVIDERS, chooseProvider \} from "\.\.\/runtime\/providers\.js"/);
  assert.match(peer, /id="byok-provider"/);
  assert.ok(!peer.includes('sk-proj")'), "peer must not limit OpenAI routing to sk-proj keys");
  assert.equal(chooseProvider("auto", "sk-abc123legacy"), "openai");
});

test("Peer fleet table uses stacked mobile cards with data-label attributes", () => {
  const peer = fs.readFileSync(path.join(ROOT, "peer-tugboat/index.html"), "utf8");
  assert.match(peer, /id="fleet-table"/);
  assert.match(peer, /#fleet-table td::before \{ content:attr\(data-label\)/);
  for (const label of ["Tug", "HP", "Bollard Pull", "Status", "ETA"]) assert.ok(peer.includes(', "' + label + '")'), label);
});
