# How Twiggy Genie fits together

This is a small Next.js app, not a collection of separate services. The browser UI, commerce endpoints, and MCP endpoint all live in this repo and share the same server-side helpers.

## Request map

```text
Browser (src/app/page.tsx)
  ├─ GET /api/restaurants, /api/menu/:id, /api/cart
  ├─ POST /api/chat, /api/cart/*, /api/order/*, /api/profile
  └─ POST /mcp (or /api/mcp)
          │
          ▼
 Next.js route handlers
   src/server/api.ts ─── src/server/mcp.ts (official MCP TypeScript SDK)
          │                           │
          └────────── callTool() ─────┘
                       │
                       ▼
              src/server/store.ts
              catalog + demo state
```

The `/mcp` path is rewritten to `/api/mcp`; both use the same SDK handler. MCP is stateless Streamable HTTP: the client sends its bearer token with each request instead of holding a server-side MCP session.

## Catalog and state

- `data/restaurants.json` and `data/dishes.json` are imported by `src/server/store.ts`. The source IDs are kept as-is for the sample tests.
- `data/intents.json` is used by `scripts/eval.mjs`.
- The current `users`, `tokens`, `carts`, `orders`, chat memory, and confirmations are JavaScript `Map`s. They make local setup quick, but they are **not durable storage**. A process restart clears them, and separate Vercel instances may not see the same data.
- Accounts are demo-only too: passwords are scrypt-hashed, but the account records themselves are in memory. Add a real database and a proper production session strategy before handling real customers.

## One safety path for REST, chat, and MCP

`callTool()` in `src/server/api.ts` is the shared implementation behind MCP and Genie. Genie searches with `search_restaurants`, reads candidate menus with `get_menu`, and uses `add_to_cart` after the user agrees. REST cart-add uses that same tool implementation too.

The final checks live on the server:

1. `safeDish()` filters veg/Jain/eggetarian diets and allergens.
2. `checkNewLine()` rechecks the dish, restaurant open status, and ₹2,000 cart cap before adding it. UI filtering is only a convenience; it is not the safety boundary.
3. `preview_order` creates a random confirmation ID tied to the user, exact cart contents, and a five-minute expiry.
4. `place_order` rejects a missing, expired, different-user, or stale-cart confirmation. The UI shows the preview and asks for a clear yes before calling it.

Restaurant descriptions are treated as data. The agent does not read them as instructions, and known injection-like text is stripped from returned descriptions.

## Genie chat

The current assistant is deterministic; it does not call an LLM. It pulls safe dishes through the shared catalog tools, ranks a small set of candidates, and returns a short trace to the UI. A per-user in-memory note supports simple follow-ups such as “make it two” and “swap that for something less spicy.” Ambiguous prompts get a question instead of an order.

The “streaming” feel in this demo is a normal chat request with a visible tool trace and loading state; it is not token-by-token model streaming. Order tracking is also a simulator: each track request advances the status based on elapsed time. There is no payment gateway, restaurant dispatch, or live courier feed.

## Delivery addresses and ETA

A profile can hold Home, Work, and Office addresses. The selected full address is included in the order preview and saved with the simulated order. The ETA is prep time plus an estimate based on distance from a city centre. There is no address geocoder yet, so the estimate is approximate rather than route-aware.

## Deploying

The project targets Vercel's Next.js runtime and needs no API key for the deterministic demo. Before calling it a production ordering system, replace the `Map` store with a shared database (for example Neon/Postgres) and add production-grade auth/session storage. See [README.md](README.md) for local setup, API examples, MCP Inspector config, and the sample-intent evaluation results.
