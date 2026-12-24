# Twiggy Genie

Twiggy Genie is a food-ordering demo built around a practical rule: diet and allergy checks belong on the server, not just in the assistant's prompt. It includes a Next.js web app, a small commerce API, MCP tools, and an evaluation script for the supplied sample requests.

For the request flow and the parts that are still simulated, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app makes a demo user on first visit. Use the profile button to set a city, diet, allergens, and budget, and to save Home, Work, or Office addresses. Include the flat or house number, street, area, city, and PIN code; Genie shows the selected address before checkout. The built-in assistant works without an API key. If port 3000 is already in use, run `npm run dev -- -p 3001` instead.

## Optional LLM

Genie currently uses deterministic matching; there is no LLM adapter wired in, and no key is needed to run it. If you add a provider later, keep its key server-side (for example, in Vercel project environment variables), never in a `NEXT_PUBLIC_*` variable or in Git.

## User and test auth

`POST /api/eval/token` creates a fresh user and returns a bearer token. Example:

```bash
curl -s http://localhost:3000/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"profile":{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}}'
```

Send the returned token as `Authorization: Bearer <token>` on API and MCP calls. The UI also has demo sign-up and login (`POST /api/auth/signup` and `/api/auth/login`); both accept an email, a password of at least eight characters, and an optional profile. Passwords are scrypt-hashed, but user and session records are still in memory. They disappear on restart and aren't suitable for production accounts.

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
