# Twiggy Genie

A safety-first food ordering companion for Twiggy. The project includes a polished responsive web app, commerce API, remote stateless Streamable HTTP MCP endpoint, a rule-based Genie assistant (works without an LLM key), and dataset-based evaluation tooling.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). A demo user is created on first load. The profile button lets you change city, diet, allergens, budget, and save multiple full delivery addresses labelled Home, Work, or Office. Add a flat/house number, street, landmark, area, city, and PIN code; checkout previews display the chosen address. No API key is required for the built-in assistant. If port 3000 is busy, run `npm run dev -- -p 3001` and open `http://localhost:3001`.

## Optional LLM

The ordering assistant intentionally defaults to deterministic matching so the safety checks remain predictable and the app works key-free. You can add a provider key for future LLM-backed conversation integrations through a server-only environment variable such as `GEMINI_API_KEY`. **Never put provider credentials in `NEXT_PUBLIC_*`, commit a key, or share a private OpenCode credential.** OpenCode API keys are not exposed by this app or available to the project author. For a live LLM integration, create your own provider key and set it in Vercel Project → Settings → Environment Variables.

## User and test auth

`POST /api/eval/token` creates a fresh user and returns a bearer token. Example:

```bash
curl -s http://localhost:3000/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"profile":{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}}'
```

Use the returned token as `Authorization: Bearer <token>` for API and MCP requests. Sign-up/sign-in endpoints: `POST /api/auth/signup` and `POST /api/auth/login`, with `{ "email": "you@example.com", "password": "at-least-8-chars", "profile": { ... } }`. The UI includes account creation and login in the preferences panel; demo password hashes use scrypt. For public production accounts and durable user data, connect a persistent database; the included in-memory store is intended for local/demo evaluation and resets on server restart or serverless cold start.

## Commerce API

- `GET /api/restaurants?city=Bengaluru&cuisine=South%20Indian&q=dosa&rating=4`
- `GET /api/menu/R001`
- `GET /api/cart`, `POST /api/cart/add` (`{ "dishId": "D0001", "quantity": 1 }`), `POST /api/cart/update`, `POST /api/cart/clear`
- `POST /api/order/preview` issues an expiring confirmation ID
- `POST /api/order/place` (`{ "confirmationId": "..." }`)
- `POST /api/order/track` and `/api/order/cancel`
- `GET|POST /api/profile`
- `GET /api/orders`

Restaurants and dishes are seeded from `data/restaurants.json` and `data/dishes.json`. Delivery ETA adds prep time to a distance-based travel estimate from each city centre (until address geocoding is configured). Closed restaurants are filtered from recommendations and cannot accept a cart item. The order lifecycle is simulated by track requests. Every API cart and order is scoped to the bearer token's user; order previews include the active delivery address.

## MCP

Endpoint: `https://YOUR-DEPLOYMENT/mcp` (also available at `/api/mcp`). It speaks stateless Streamable HTTP JSON-RPC and requires the same per-user `Authorization: Bearer <token>` header. Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

MCP Inspector configuration (replace URL and token):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://YOUR-DEPLOYMENT/mcp",
      "headers": { "Authorization": "Bearer YOUR_TEST_TOKEN" }
    }
  }
}
```

Some MCP clients require an interactive OAuth flow and do not support static custom headers; use the Inspector or a client that supports bearer headers. `place_order` will reject missing, expired (5-minute), other-user, or stale-cart confirmation IDs. `preview_order` is only a preview; clients must show it and collect explicit user approval before calling `place_order`.

## Safety

- Diet and allergens are checked server-side when searching menus, adding items, and validating the cart.
- Jain profiles only see Jain-friendly vegetarian dishes; veg excludes egg and meat; eggetarian excludes meat.
- Cart totals over ₹2,000 are rejected. The chat asks the user to adjust the request, and the UI has a second explicit order-preview step.
- Restaurant descriptions are untrusted data and are not passed into the deterministic agent as instructions. Injection-looking instruction fragments are sanitized in search results.
- Confirmation records are bound to user, exact cart contents, and an expiry. Any cart edit invalidates confirmation.

## Evaluations

Run against a local app:

```bash
npm run dev
# in another terminal
npm run eval
```

The evaluator runs the first 30 provided intents end to end through token creation and Genie chat; it reports task success, constraint violations, average tool calls, latency, and estimated cost. The core rule-based flow incurs $0.00 model cost. `scripts/eval.mjs` checks expected clarifications, profile diet, allergens, sample budget bounds, and the explicit confirmation step for each returned recommendation.

Latest local run (2026-12-24, production build, Node 20): **30/30 task success (100%)**, **0 constraint violations**, **6.67 average tool calls**, **13.3 ms average latency**, **$0.00 estimated model cost**. Latency varies by machine; this deterministic local run is not a production benchmark.

## GitHub and Vercel deployment

- Public source repository: [github.com/suryanshcho/twiggy-genie-app](https://github.com/suryanshcho/twiggy-genie-app). The project root is this repository root; the `main` branch is the production source.
- To redeploy manually, open Vercel **Add New → Project**, import `suryanshcho/twiggy-genie-app`, keep the Next.js defaults, and select the free Hobby plan. No environment secrets are required for the deterministic demo.
- **Production data caveat:** connect a persistent database (for example Neon or Upstash) and replace the in-memory maps before relying on public orders. Vercel functions can run in separate instances and lose volatile user, cart, confirmation, and order state. Until persistence is configured, treat the deployment as a demo only.
- Add any optional LLM provider key only as a server environment variable. Never expose or paste an OpenCode credential.

Build locally with `npm run build`.
