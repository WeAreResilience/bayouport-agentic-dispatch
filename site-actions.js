/**
 * Live website_* actions for BayouPort Agentic Dispatch.
 * Mutates live in-browser harbor state & generates Web Crypto SHA-256 dispatch receipts.
 */
export function createHarborStore() {
  return {
    berths: [
      { id: "BERTH-A1", name: "Atchafalaya Deep Slip 1", maxDraftFt: 28, status: "OPEN", vessel: null },
      { id: "BERTH-B2", name: "Berwick Heavy Bulk Pier", maxDraftFt: 22, status: "OCCUPIED", vessel: "MV Pelican Runner" },
      { id: "BERTH-C3", name: "Morgan City Offshore Quay", maxDraftFt: 19, status: "OPEN", vessel: null }
    ],
    receipts: []
  };
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function createSiteActions(store, onMutate = () => {}) {
  return {
    website_list_berths() {
      return store.berths.map((b) => ({ ...b }));
    },
    website_check_clearance({ vesselName, draftFt, hazmat = false }) {
      const eligible = store.berths.filter((b) => b.status === "OPEN" && b.maxDraftFt >= draftFt);
      const cleared = eligible.length > 0 && !hazmat;
      return {
        vesselName,
        draftFt,
        hazmat,
        cleared,
        eligibleBerths: eligible.map((b) => b.id),
        reason: cleared
          ? `Cleared for ${eligible[0].id} (max draft ${eligible[0].maxDraftFt} ft)`
          : hazmat
            ? "Hazmat vessels require USCG Captain of the Port manual permit."
            : "No open berth meets vessel draft requirement."
      };
    },
    website_assign_berth({ berthId, vesselName }) {
      const berth = store.berths.find((b) => b.id === berthId);
      if (!berth) return { ok: false, error: `Unknown berth ${berthId}` };
      if (berth.status !== "OPEN") return { ok: false, error: `${berthId} is already occupied by ${berth.vessel}` };
      berth.status = "ASSIGNED";
      berth.vessel = vesselName;
      onMutate(store);
      return { ok: true, berth: { ...berth } };
    },
    async website_seal_dispatch_receipt({ vesselName, berthId, tugName }) {
      const timestamp = new Date().toISOString();
      const payload = JSON.stringify({ vesselName, berthId, tugName, timestamp });
      const hash = await sha256Hex(payload);
      const receipt = { vesselName, berthId, tugName, timestamp, sha256: hash };
      store.receipts.unshift(receipt);
      onMutate(store);
      return receipt;
    }
  };
}
