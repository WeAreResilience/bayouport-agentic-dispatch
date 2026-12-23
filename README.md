# BayouPort Agentic Dispatch

A browser-native Gulf Coast port dispatch desk built for the Cognizant Open Agentic Web Challenge. It follows the Worldwide Open Agentic Web MVP Profile 0.3 and runs entirely as static HTML/JS/JSON, with no backend server.

## What is here
- `agent-manifest.json`: the site's published agent manifest (Profile 0.3).
- `bayouport_dispatch.network.json`: the four-agent dispatch network.
- `links.json`: spec section 3.3 links file that binds the named link `bayou_tug_fleet` to the peer site.
- `peer-tugboat/`: a second, real static agent site (Atchafalaya Tug & Assist Fleet) with its own page, manifest, network, actions, and fleet list.
- `runtime/`: the in-browser runtime, model-provider routing, and a built-in structural self-check (the self-check is not the official Cognizant conformance checker).
- `site-actions.js`: the site's `website_*` actions.
- `vercel.json` and `_headers`: hosting config that sends `Access-Control-Allow-Origin: *`.
- `media/screenshots/`: screenshots of the main site and the peer site.

## How it works
1. The visitor starts a dispatch. The coordinator lists open berths and the compliance auditor checks the vessel's draft.
2. Before anything changes on the berth board, a Cross-Site Consent Card asks whether the linked tug fleet may be contacted.
3. If the visitor approves, the runtime reads `links.json`, resolves `bayou_tug_fleet`, loads the peer manifest and network, and reads the peer fleet list. If the visitor declines, nothing is requested from the peer site.
4. A SHA-256 receipt is sealed at the end.

With no key, the page runs a clearly labeled deterministic local mode. A visitor may enter their own key for Mozilla Otari, OpenRouter, OpenAI, or a custom OpenAI-compatible endpoint. The key stays in browser sessionStorage, goes only to the chosen model provider, and is never sent to the peer site.

## Run locally
Requires Node.js 22 or newer. No npm packages are needed.

```shell
npm test                      # runs the verification tests
npm run serve                 # serves the site with CORS on http://127.0.0.1:4173/
```

## License
MIT. Copyright (c) 2026 RESILIENCE Agentic Solutions LLC.
