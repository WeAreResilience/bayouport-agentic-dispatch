/**
 * Open Agentic Web MVP Profile 0.3 Conformance Validator (MIT Licensed)
 * Built-in structural self-check only; it is NOT the official Cognizant conformance checker.
 * Reusable community component — works in both Browser (ESM) and Node.js 22+.
 */
export function validateAgentManifest(manifest) {
  const checks = [];
  const add = (id, pass, detail) => checks.push({ id, pass: Boolean(pass), detail });

  add("M1-spec-version", manifest?.spec_version === "0.3" || manifest?.spec_version === "0.2",
    `spec_version is "${manifest?.spec_version ?? "missing"}"`);
  add("M2-networks-array", Array.isArray(manifest?.networks) && manifest.networks.length > 0,
    `networks count: ${Array.isArray(manifest?.networks) ? manifest.networks.length : 0}`);
  const net = manifest?.networks?.[0];
  add("M3-network-fields", Boolean(net?.name && net?.front_man && net?.hocon),
    net ? `name=${net.name}, front_man=${net.front_man}, hocon=${net.hocon}` : "missing primary network");
  add("M4-llm-router", Boolean(manifest?.llm_router && typeof manifest.llm_router === "object"),
    manifest?.llm_router ? `default_mode=${manifest.llm_router.default_mode}` : "missing llm_router");
  add("M5-peer-policy-safe",
    manifest?.peer_policy?.require_visitor_consent === true &&
    manifest?.peer_policy?.forward_visitor_keys_to_peers === false,
    "visitor consent required & visitor keys never forwarded to peers");

  return {
    passed: checks.every((c) => c.pass),
    score: `${checks.filter((c) => c.pass).length}/${checks.length}`,
    checks
  };
}

export function validateNetworkGraph(manifest, network) {
  const checks = [];
  const add = (id, pass, detail) => checks.push({ id, pass: Boolean(pass), detail });
  const declared = manifest?.networks?.[0];
  const toolNames = new Set((network?.tools || []).filter((t) => !t.toolbox && !t.class).map((t) => t.name));

  add("N1-name-matches", Boolean(declared && network?.network_name === declared.name),
    `manifest="${declared?.name}" vs network="${network?.network_name}"`);
  add("N2-front-man-exists", Boolean(declared && toolNames.has(declared.front_man)),
    `front_man "${declared?.front_man}" present in tools`);
  add("N3-non-empty-tools", Array.isArray(network?.tools) && network.tools.length >= 1,
    `agent nodes: ${network?.tools?.length ?? 0}`);

  const allLeafTools = [];
  for (const agent of network?.tools || []) {
    for (const ref of agent.tools || []) {
      if (!toolNames.has(ref)) allLeafTools.push(ref);
    }
  }
  add("N4-typed-actions-or-peers", allLeafTools.length > 0,
    `leaf actions/peer refs: ${allLeafTools.join(", ")}`);

  return {
    passed: checks.every((c) => c.pass),
    score: `${checks.filter((c) => c.pass).length}/${checks.length}`,
    checks
  };
}
