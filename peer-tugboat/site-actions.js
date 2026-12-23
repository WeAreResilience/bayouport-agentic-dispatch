/**
 * Site action for the Atchafalaya Tug & Assist Fleet peer site.
 * Reads the peer site's published fleet.json (same folder) and returns the tug list.
 */
export async function website_get_available_tugs({ fetchImpl = fetch, baseUrl = new URL("./", import.meta.url).href } = {}) {
  const url = new URL("./fleet.json", baseUrl).href;
  const res = await fetchImpl(url, { credentials: "omit" });
  if (!res.ok) return { ok: false, error: `fleet.json answered ${res.status}` };
  const data = await res.json();
  const tugs = Array.isArray(data.tugs) ? data.tugs : [];
  return {
    ok: true,
    fleet: data.fleet,
    homePort: data.home_port,
    tugs,
    available: tugs.filter((t) => t.status === "AVAILABLE")
  };
}
