/**
 * BayouPort In-Browser Agentic Web Runtime (Open Agentic Web MVP Profile 0.3)
 *
 * Two modes:
 *  - deterministic-local: no API key. A fixed, scripted 4-agent flow runs in the browser.
 *  - byok:<provider>: the visitor supplies their own key. The runtime sends the published
 *    agents' instructions and tool schemas to the provider's OpenAI-compatible
 *    /chat/completions endpoint and runs the tool calls the model asks for.
 *
 * Cross-site peer call (spec section 3.2): reads links.json, resolves the named link
 * "bayou_tug_fleet", fetches the peer agent-manifest.json, picks the exact network,
 * fetches its network definition, then reads the peer's published fleet.json.
 * None of this happens before the visitor approves the Cross-Site Consent Card, and no
 * request to the peer carries an API key, Authorization header, or sly_data.
 */
import { validateAgentManifest, validateNetworkGraph } from "./validator.js";

export const PEER_LINK_NAME = "bayou_tug_fleet";
export const LOCAL_NETWORK_NAME = "bayouport_dispatch";

export { PROVIDERS, detectProviderFromKey, chooseProvider } from "./providers.js";
import { PROVIDERS, chooseProvider } from "./providers.js";

export function resolveProvider(byok) {
  if (!byok || !byok.apiKey) return null;
  const provider = chooseProvider(byok.provider, byok.apiKey);
  const base = PROVIDERS[provider];
  const baseUrl = String(byok.baseUrl || base.baseUrl || "").replace(/\/+$/, "");
  if (!/^https?:\/\//.test(baseUrl)) throw new Error("Custom provider needs an http(s) endpoint base URL.");
  return { provider, baseUrl, model: byok.model || base.model, apiKey: byok.apiKey };
}

/** Folder URL that holds this page (drops index.html and any query/#). */
export function siteBaseOf(href) {
  const u = new URL(href);
  u.search = "";
  u.hash = "";
  if (!u.pathname.endsWith("/")) u.pathname = u.pathname.replace(/[^/]*$/, "");
  return u.href;
}

const str = (description) => ({ type: "string", description });
export const TOOL_SCHEMAS = {
  website_list_berths: { description: "List every harbor berth with its status, max draft, and vessel.", parameters: { type: "object", properties: {} } },
  website_check_clearance: {
    description: "Check draft and hazmat safety clearance for a vessel and list eligible open berths.",
    parameters: { type: "object", properties: { vesselName: str("Vessel name"), draftFt: { type: "number", description: "Vessel draft in feet" }, hazmat: { type: "boolean", description: "True if the vessel carries hazardous cargo" } }, required: ["vesselName", "draftFt"] }
  },
  website_assign_berth: {
    description: "Assign a vessel to an open berth. Changes the live berth board.",
    parameters: { type: "object", properties: { berthId: str("Berth id, e.g. BERTH-A1"), vesselName: str("Vessel name") }, required: ["berthId", "vesselName"] }
  },
  website_seal_dispatch_receipt: {
    description: "Seal a tamper-evident SHA-256 dispatch receipt.",
    parameters: { type: "object", properties: { vesselName: str("Vessel name"), berthId: str("Assigned berth id"), tugName: str("Assigned tug name, or NONE") }, required: ["vesselName", "berthId"] }
  },
  [PEER_LINK_NAME]: {
    description: "Ask the linked peer agent site (Atchafalaya Tug & Assist Fleet) for an available tug and escort ETA. The visitor is asked for consent before any contact with the peer site.",
    parameters: { type: "object", properties: { vesselName: str("Vessel name"), berthId: str("Berth id") } }
  }
};

export class OpenAgenticRuntime {
  constructor({ manifest, network, siteActions, requestPeerConsent, fetchImpl, siteBase, linksUrl, peerNetwork } = {}) {
    this.manifest = manifest;
    this.network = network;
    this.siteActions = siteActions;
    this.requestPeerConsent = requestPeerConsent || (async () => false);
    this.fetchImpl = fetchImpl || ((...a) => fetch(...a));
    this.siteBase = siteBase || (typeof location !== "undefined" ? siteBaseOf(location.href) : "http://localhost/");
    this.linksUrl = linksUrl || new URL("./links.json", this.siteBase).href;
    this.peerNetwork = peerNetwork || null;
    this.trace = [];
  }

  log(agent, action, detail, extra = {}) {
    const entry = { ts: new Date().toISOString(), agent, action, detail, ...extra };
    this.trace.push(entry);
    return entry;
  }

  auditSelf() {
    return {
      checker: "Built-in structural self-check (runtime/validator.js). This is not the official Cognizant conformance checker.",
      manifest: validateAgentManifest(this.manifest),
      network: validateNetworkGraph(this.manifest, this.network)
    };
  }

  agents() {
    return (this.network?.tools || []).filter((t) => t && !t.toolbox && !t.class);
  }

  agentByName(name) {
    return this.agents().find((a) => a.name === name) || null;
  }

  // ---------- Cross-site peer (spec section 3.2) ----------

  async peerGet(url, sent) {
    sent.push({ url, method: "GET", credentials: "omit", headers: {} });
    const res = await this.fetchImpl(url, { method: "GET", credentials: "omit" });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return res.json();
  }

  /** Resolve links.json -> peer manifest -> exact network -> network definition. Read-only. */
  async loadPeerDefinition() {
    const sent = [];
    const links = await this.peerGet(this.linksUrl, sent);
    if (typeof links?.version === "undefined" || !links?.networks || typeof links.networks !== "object") {
      throw new Error("links.json is missing version or networks (spec section 3.3).");
    }
    const binding = links.networks?.[LOCAL_NETWORK_NAME]?.[PEER_LINK_NAME];
    if (typeof binding !== "string" || !binding) throw new Error(`links.json has no binding for ${PEER_LINK_NAME}.`);
    const peerNetworkUrl = new URL(binding, this.siteBase);
    const segs = peerNetworkUrl.pathname.split("/").filter(Boolean);
    const requested = decodeURIComponent(segs.pop() || "");
    const peerBase = `${peerNetworkUrl.origin}/${segs.length ? segs.join("/") + "/" : ""}`;
    const manifestUrl = new URL("agent-manifest.json", peerBase).href;
    const peerManifest = await this.peerGet(manifestUrl, sent);
    const entry = (peerManifest?.networks || []).find((n) => n.name === requested);
    if (!entry) throw new Error(`Peer manifest has no network named exactly "${requested}".`);
    const networkUrl = new URL(entry.hocon, peerBase).href;
    const peerNetwork = await this.peerGet(networkUrl, sent);
    this.peerNetwork = peerNetwork;
    return { linksVersion: links.version, binding, peerNetworkUrl: peerNetworkUrl.href, peerBase, manifestUrl, requested, entry, networkUrl, peerManifest, peerNetwork, sent };
  }

  /** Full consented peer call: definition + fleet.json, then pick an available tug that fits. */
  async callPeerFleet({ vesselName, draftFt }) {
    const def = await this.loadPeerDefinition();
    const fleetUrl = new URL("fleet.json", def.peerBase).href;
    const fleet = await this.peerGet(fleetUrl, def.sent);
    const tugs = Array.isArray(fleet?.tugs) ? fleet.tugs : [];
    const minHp = Math.max(2000, Math.round(Number(draftFt) * 180));
    const fit = tugs
      .filter((t) => t.status === "AVAILABLE" && Number(t.horsepower) >= minHp)
      .sort((a, b) => Number(a.etaMinutes) - Number(b.etaMinutes))[0];
    return {
      source: "peer-site",
      fleet: fleet?.fleet || def.entry.name,
      peerNetwork: def.requested,
      peerFrontMan: def.entry.front_man,
      filesRead: def.sent.map((s) => s.url),
      requestsSent: def.sent,
      vesselName,
      assignedTug: fit ? `${fit.name} (${Number(fit.horsepower).toLocaleString("en-US")} HP)` : "NONE (no available peer tug fits this vessel)",
      etaMinutes: fit ? fit.etaMinutes : null,
      tugsListed: tugs.length
    };
  }

  async consentThenPeer({ vesselName, berthId, draftFt }) {
    const peerReq = {
      targetPeer: "Atchafalaya Tug & Assist Fleet",
      linkName: PEER_LINK_NAME,
      linksUrl: this.linksUrl,
      network: PEER_LINK_NAME,
      payload: { vesselName, berthId, draftFt },
      forwardsKeys: false,
      forwardsSlyData: false
    };
    const approved = Boolean(await this.requestPeerConsent(peerReq));
    if (!approved) {
      this.log("peer_tugboat_broker", "cross_site_declined", "Visitor declined the cross-site peer call. No request was sent to the peer site.");
      return { approved: false, tugResult: { source: "none", assignedTug: "NONE (Visitor declined cross-site peer call)", etaMinutes: null, filesRead: [] } };
    }
    this.log("peer_tugboat_broker", "cross_site_consent_approved", "Visitor approved. Reading links.json and the peer site's public files (no keys, no sly_data).");
    try {
      const tugResult = await this.callPeerFleet({ vesselName, draftFt });
      this.log("peer_tugboat_broker", "cross_site_peer_call",
        `Read ${tugResult.filesRead.length} peer files via links.json binding "${PEER_LINK_NAME}"; peer ${tugResult.peerNetwork} offered ${tugResult.assignedTug} (ETA ${tugResult.etaMinutes} min)`,
        { filesRead: tugResult.filesRead });
      return { approved: true, tugResult };
    } catch (err) {
      this.log("peer_tugboat_broker", "cross_site_peer_error", `Peer call failed: ${err.message}`);
      return { approved: true, tugResult: { source: "peer-error", assignedTug: `NONE (peer call failed: ${err.message})`, etaMinutes: null, filesRead: [] } };
    }
  }

  // ---------- BYOK model call ----------

  byokTools() {
    const names = ["website_list_berths", "website_check_clearance", "website_assign_berth", "website_seal_dispatch_receipt", PEER_LINK_NAME];
    return names.map((name) => ({ type: "function", function: { name, ...TOOL_SCHEMAS[name] } }));
  }

  systemPrompt() {
    const lines = this.agents().map((a) => `[${a.name}] ${a.instructions || ""}`);
    return [
      "You are running the published BayouPort agent network bayouport_dispatch in the visitor's browser.",
      ...lines,
      "Rules: call website_check_clearance before assigning. Call bayou_tug_fleet before website_assign_berth, because the berth is assigned only after the visitor answers the Cross-Site Consent Card. Seal the receipt last. Then reply in one or two short sentences."
    ].join("\n");
  }

  async callModel(cfg, messages, tools) {
    const url = `${cfg.baseUrl}/chat/completions`;
    const body = { model: cfg.model, temperature: 0.1, messages, tools, tool_choice: "auto" };
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const msg = data?.error?.message || data?.message || `HTTP ${res.status}`;
      throw new Error(`Model request to ${new URL(url).host} failed: ${msg}`);
    }
    return { url, data };
  }

  // ---------- Main dispatch ----------

  async runDispatchScenario({ vesselName = "MV Bayou Star", draftFt = 18, hazmat = false, byok = null, userMessage = null } = {}) {
    this.trace = [];
    let cfg = null;
    let modeError = null;
    try { cfg = resolveProvider(byok); } catch (e) { modeError = e.message; }
    if (cfg) return this.runByok({ vesselName, draftFt, hazmat, cfg, userMessage });
    const res = await this.runDeterministic({ vesselName, draftFt, hazmat });
    if (modeError) res.modeError = modeError;
    return res;
  }

  async runDeterministic({ vesselName, draftFt, hazmat }) {
    this.log("harbor_coordinator", "route", `Received dispatch request for ${vesselName} (draft ${draftFt} ft)`);
    const berths = this.siteActions.website_list_berths();
    this.log("berth_scheduler", "website_list_berths", `Found ${berths.filter((b) => b.status === "OPEN").length} open berths`);
    const clearance = this.siteActions.website_check_clearance({ vesselName, draftFt, hazmat });
    this.log("compliance_auditor", "website_check_clearance", clearance.reason);
    if (!clearance.cleared) return { ok: false, mode: "deterministic-local", clearance, trace: this.trace };

    const targetBerth = clearance.eligibleBerths[0];
    this.log("berth_scheduler", "berth_planned", `Planned ${targetBerth} for ${vesselName}. Berth board unchanged until the visitor answers the Cross-Site Consent Card.`);

    // Consent BEFORE any berth mutation.
    const { approved, tugResult } = await this.consentThenPeer({ vesselName, berthId: targetBerth, draftFt });

    const assigned = this.siteActions.website_assign_berth({ berthId: targetBerth, vesselName });
    this.log("berth_scheduler", "website_assign_berth", assigned.ok ? `Assigned ${vesselName} -> ${targetBerth} (after consent answer: ${approved ? "approved" : "declined"})` : assigned.error);

    const receipt = await this.siteActions.website_seal_dispatch_receipt({ vesselName, berthId: targetBerth, tugName: tugResult.assignedTug });
    this.log("compliance_auditor", "website_seal_dispatch_receipt", `Sealed SHA-256 receipt ${receipt.sha256.slice(0, 16)}...`);

    return { ok: assigned.ok, mode: "deterministic-local", consent: approved ? "approved" : "declined", clearance, assigned, tugResult, receipt, trace: this.trace };
  }

  async runByok({ vesselName, draftFt, hazmat, cfg, userMessage }) {
    const state = { consentAnswered: false, consentApproved: null, tugResult: null, assigned: null, receipt: null, clearance: null, modelReplies: [], modelRequests: [] };
    this.log("harbor_coordinator", "route", `Received dispatch request for ${vesselName} (draft ${draftFt} ft) in byok:${cfg.provider} mode`);
    const messages = [
      { role: "system", content: this.systemPrompt() },
      { role: "user", content: userMessage || `Dispatch vessel ${vesselName}, draft ${draftFt} ft${hazmat ? ", carrying hazmat" : ""}. Check clearance, ask the tug fleet, assign a berth, and seal the receipt.` }
    ];
    const tools = this.byokTools();

    const ensureConsent = async (berthId) => {
      if (state.consentAnswered) return;
      const r = await this.consentThenPeer({ vesselName, berthId, draftFt });
      state.consentAnswered = true;
      state.consentApproved = r.approved;
      state.tugResult = r.tugResult;
      return r;
    };

    const execTool = async (name, args) => {
      switch (name) {
        case "website_list_berths": {
          const b = this.siteActions.website_list_berths();
          this.log("berth_scheduler", name, `Found ${b.filter((x) => x.status === "OPEN").length} open berths`);
          return b;
        }
        case "website_check_clearance": {
          const c = this.siteActions.website_check_clearance({ vesselName, draftFt, hazmat, ...args, vesselName: args?.vesselName || vesselName });
          state.clearance = c;
          this.log("compliance_auditor", name, c.reason);
          return c;
        }
        case PEER_LINK_NAME: {
          const berthId = args?.berthId || state.clearance?.eligibleBerths?.[0] || "unassigned";
          const r = await ensureConsent(berthId);
          return r ? { consent: r.approved ? "approved" : "declined", ...r.tugResult } : { consent: state.consentApproved ? "approved" : "declined", ...state.tugResult, note: "Consent was already answered earlier in this run." };
        }
        case "website_assign_berth": {
          if (!state.clearance) state.clearance = this.siteActions.website_check_clearance({ vesselName, draftFt, hazmat });
          if (!state.clearance.cleared) return { ok: false, error: `Cannot assign: ${state.clearance.reason}` };
          const berthId = args?.berthId && state.clearance.eligibleBerths.includes(args.berthId) ? args.berthId : state.clearance.eligibleBerths[0];
          await ensureConsent(berthId);
          if (state.assigned?.ok) return { ...state.assigned, note: "Already assigned in this run." };
          const a = this.siteActions.website_assign_berth({ berthId, vesselName });
          state.assigned = a;
          this.log("berth_scheduler", name, a.ok ? `Assigned ${vesselName} -> ${berthId} (after consent answer)` : a.error);
          return a;
        }
        case "website_seal_dispatch_receipt": {
          if (!state.assigned?.ok) return { ok: false, error: "Cannot seal: no berth assigned yet." };
          const rec = await this.siteActions.website_seal_dispatch_receipt({ vesselName, berthId: state.assigned.berth.id, tugName: state.tugResult?.assignedTug || "NONE" });
          state.receipt = rec;
          this.log("compliance_auditor", name, `Sealed SHA-256 receipt ${rec.sha256.slice(0, 16)}...`);
          return rec;
        }
        default:
          return { ok: false, error: `Unknown tool ${name}` };
      }
    };

    let finalText = null;
    let error = null;
    try {
      for (let step = 0; step < 8; step++) {
        const { url, data } = await this.callModel(cfg, messages, tools);
        state.modelRequests.push(url);
        const msg = data?.choices?.[0]?.message || {};
        const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
        this.log("harbor_coordinator", "model_response", `${new URL(url).host} (${data?.model || cfg.model}) replied with ${calls.length} tool call(s)${msg.content ? " and text" : ""}`,
          { modelText: msg.content || null, toolCalls: calls.map((c) => c.function?.name) });
        if (msg.content) state.modelReplies.push(msg.content);
        if (!calls.length) { finalText = msg.content || ""; break; }
        messages.push({ role: "assistant", content: msg.content ?? null, tool_calls: calls });
        for (const c of calls) {
          let args = {};
          try { args = c.function?.arguments ? JSON.parse(c.function.arguments) : {}; } catch { args = {}; }
          const result = await execTool(c.function?.name, args);
          messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(result) });
        }
      }
    } catch (e) {
      error = e.message;
      this.log("harbor_coordinator", "model_error", error);
    }

    // Finish any step the model skipped, keeping the consent-before-assignment order.
    if (!state.assigned?.ok && !error) {
      if (!state.clearance) await execTool("website_check_clearance", {});
      if (state.clearance.cleared) {
        await execTool("website_assign_berth", {});
        this.log("berth_scheduler", "fallback", "Model did not assign a berth; runtime completed the assignment after the consent answer.");
      }
    }
    if (state.assigned?.ok && !state.receipt) {
      await execTool("website_seal_dispatch_receipt", {});
    }
    if (!state.tugResult) state.tugResult = { source: "none", assignedTug: "NONE (peer tug not requested)", etaMinutes: null, filesRead: [] };

    return {
      ok: Boolean(state.assigned?.ok) && !error,
      mode: `byok:${cfg.provider}`,
      model: { provider: cfg.provider, endpoint: `${cfg.baseUrl}/chat/completions`, model: cfg.model, requests: state.modelRequests.length, replies: state.modelReplies, finalText, error },
      consent: state.consentAnswered ? (state.consentApproved ? "approved" : "declined") : "not requested",
      clearance: state.clearance,
      assigned: state.assigned,
      tugResult: state.tugResult,
      receipt: state.receipt,
      trace: this.trace
    };
  }
}
