# BayouPort Agentic Dispatch — Cognizant Open Agentic Web Challenge ($10,000)

- **Deadline:** January 11, 2027 at 10:00 AM CT
- **Prize Pool:** $10,000 cash ($5K / $3K / $2K) + Mozilla credits
- **Extra Spend:** $0.00 (100% static HTML/JS/JSON, zero server runtime, zero CI burn)
- **Status:** Published. Live site and public source repo are online. Not yet submitted on Devpost.
- **Live site (HTTPS, CORS `Access-Control-Allow-Origin: *`):** https://bayouport-agentic-dispatch.vercel.app/
- **Live peer site:** https://bayouport-agentic-dispatch.vercel.app/peer-tugboat/
- **Public source repo (MIT):** https://github.com/WeAreResilience/bayouport-agentic-dispatch

## What It Delivers
1. **Open Agentic Web MVP Profile 0.3 files:** `agent-manifest.json`, `bayouport_dispatch.network.json` (4 agents, each with a `function.description`), and a spec §3.3 `links.json` (`version` + `networks` map) that binds the named link `bayou_tug_fleet`. The linked peer site `peer-tugboat/` is a real static agent site with its own `index.html`, `agent-manifest.json`, `bayou_tug_fleet.network.json`, `site-actions.js`, and `fleet.json`. `vercel.json` and `_headers` send `Access-Control-Allow-Origin: *`.
2. **In-browser runtime (`runtime/index.js`):** With no key it runs a fixed, scripted flow labeled `deterministic-local`. With a visitor BYOK key (Mozilla Otari, OpenRouter, OpenAI, or a custom OpenAI-compatible endpoint) it makes a real `POST` to that provider's `/chat/completions` with the published agents' instructions and tool schemas, runs the tool calls the model asks for, and shows the model's replies in the trace. The key stays in browser sessionStorage and goes only to the chosen model provider.
3. **Live `website_*` actions and Cross-Site Consent Card:** The berth board does not change while the consent card is waiting. Only after the visitor approves does the runtime read `links.json`, resolve `bayou_tug_fleet`, fetch the peer manifest, pick the exact network, fetch its definition, and read `peer-tugboat/fleet.json`. Peer requests are plain GETs with no key, no Authorization header, and no `sly_data`. If the visitor declines, nothing is requested from the peer site. A Web Crypto SHA-256 receipt is sealed at the end.
4. **Built-in structural self-check (`runtime/validator.js`, MIT):** A small zero-dependency check of manifest and network structure. It is labeled in the page as a built-in self-check and is **not** the official Cognizant conformance checker.

## Official Conformance Checker Status
Both published sites were checked live on Dec 22, 2026 with the official checker from `cognizant-ai-labs/agentic-web` (commit `a54a1e4`):
- https://bayouport-agentic-dispatch.vercel.app/ : **Result: PASS, exit 0**, 26 PASS, 0 FAIL, 0 WARN, with `--scripted-only`. `N9 network.peers` passes with the full https partner URL `https://bayouport-agentic-dispatch.vercel.app/peer-tugboat/bayou_tug_fleet`.
- https://bayouport-agentic-dispatch.vercel.app/peer-tugboat/ : **Result: PASS, exit 0**, 26 PASS, 0 FAIL, 0 WARN, with `--scripted-only`.

The full run, which adds the checker's one real model request to Otari, could not be completed from the build computer: every criterion passed (0 FAIL), but the checker's browser could not open a connection to Otari (`net::ERR_TUNNEL_CONNECTION_FAILED`), so the result was not a PASS. That one real-model step still needs to be confirmed from a normal network.

## 90-Second Walkthrough Script for The Dill (Required: Entrant's Own Voice, Not AI-Generated)
Spoken narration, 230 words (about 92 seconds at 150 words per minute).

> Hi, I'm David Billiot with RESILIENCE Agentic Solutions. This is BayouPort Agentic Dispatch, our entry for the Cognizant Open Agentic Web Challenge.
>
> BayouPort is a Gulf Coast port dispatch desk that runs entirely in the browser, with no backend server. It publishes an agent manifest, a four-agent network, and a links file that points to a second agent site, the Atchafalaya Tug and Assist Fleet, which has its own page, manifest, network, and fleet list.
>
> When I run a dispatch, the coordinator lists open berths and the compliance auditor checks the vessel's draft. Before anything changes on the berth board, a consent card asks whether the tug fleet may be contacted. Nothing goes to that site until I approve, and no API key or private data is ever sent to it.
>
> When I approve, BayouPort reads the links file, loads the tug site's manifest and network, and reads its fleet list to pick an available tug. Only after I answer the card is the berth assigned, and a SHA-256 receipt is sealed.
>
> With no key, the site runs in a clearly labeled deterministic local mode. If I enter my own key for Otari, OpenRouter, OpenAI, or a custom compatible endpoint, the page sends the published agent instructions to that provider and runs the tools the model asks for.
>
> Both sites were checked with Cognizant's official conformance checker. Thanks for watching.

## Plain-English Verification & Security Proof
- **Automated tests:** `npm test` run locally on Dec 22, 2026 — **15 of 15 tests pass, 0 failures**.
- **Official Cognizant checker:** both the main site and `peer-tugboat/` returned **Result: PASS, exit 0, 0 FAILs** with `--local-site --scripted-only` (saved local logs). The full run with a real model request still needs a normal network or the public https site.
- **Zero leaked secrets:** a scan of the project files found no real API keys, tokens, or private keys. The only key-like strings are fake placeholders inside the test file. Visitor keys stay in browser sessionStorage and are never sent to the peer site.
- **License:** MIT (`LICENSE` at project root).
- **Extra spend:** $0.00. Everything is static HTML/JS/JSON, recorded and tested locally.
- **Demo media (rendered locally, Dec 22, 2026):** silent 1280x720 H.264 walkthrough ready for The Dill's own voice narration: `media/bayouport_demo_silent_for_founder_voice.mp4` (93.9 s, no audio track), plus 4 screenshots in `media/screenshots/` (`01_overview.png`, `02_consent_card_pending.png`, `03_dispatch_complete_receipt.png`, `04_peer_tugboat_site.png`).

## Still Needed Before Devpost Submission
1. Devpost screenshots (4 are in `media/screenshots/`).
2. Public YouTube walkthrough URL in The Dill's own voice (silent video: `media/bayouport_demo_silent_for_founder_voice.mp4`, kept outside the repo).
3. Optional: confirm the official checker's one real Otari model request from a normal network.

Done: live https URL with CORS, public source repo, and full https peer URL in `links.json`.
