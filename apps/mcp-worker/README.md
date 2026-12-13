# Budget OS — MCP Server (Local Stdio + Cloudflare Workers)

Privacy-first MCP server acting as a code-enforced firewall between your Master Google Sheet (via Apps Script) and AI agents (Gemini CLI, Antigravity, Claude Desktop, etc.).

## Security & Privacy Firewall (`src/privacy.ts`)

Every read tool runs through `applyPrivacyFirewall()` before any JSON leaves the server:
1. Drops every row where `is_private === true` across all tabs.
2. Enforces `Config.AI_Visibility`:
   - `share_salary: false` → strips salary rows and omits raw salary / raw safe-to-spend TRY numbers (returns percentages and pacing status only).
   - `share_investments: "NONE" | "PERCENT_ONLY" | "FULL"` → redacts raw balances/quantities unless explicitly set to `"FULL"`.
   - `share_business: false` → blocks all `Business` tab reads.

## Exposed MCP Tools

| Tool | Mode | Description |
| :--- | :--- | :--- |
| `get_spending_breakdown` | Read | Spending by tag, mandatory vs. unnecessary split, top triggers & Pluxee efficiency |
| `get_goal_progress` | Read | Milestone %, unnecessary cap %, daily pacing status & privacy-filtered investment summary |
| `get_subscriptions` | Read | Active subscriptions with monthly/annualized TRY cost & next-7-day renewals |
| `get_taksit_forecast` | Read | Active installments, monthly burden & next drop-off month |
| `log_expense` | Write | Logs a new expense directly to your Google Sheet via Apps Script |
| `save_market_data` | Write | Saves user-confirmed monthly TÜİK/ENAG/İTO inflation rows and/or daily `Market_Rates` |

---

## Option 1: Local Stdio MCP (Recommended on Mac — No Cloudflare Needed)

1. Build the standalone local MCP binary:
   ```bash
   pnpm --filter @budget-os/mcp-worker build
   ```
2. Copy `.dev.vars.example` to `.dev.vars` (gitignored) and paste your **Web App URL** and **`API_SECRET`**:
   ```bash
   cp apps/mcp-worker/.dev.vars.example apps/mcp-worker/.dev.vars
   ```
3. Register it in **Gemini CLI** (`~/.gemini/settings.json`), **Antigravity**, or **Claude Desktop**:
   ```json
   {
     "mcpServers": {
       "budget-os": {
         "command": "node",
         "args": ["/ABSOLUTE/PATH/TO/personal-finance/apps/mcp-worker/dist/stdio.mjs"]
       }
     }
   }
   ```
   *(Alternatively, omit `.dev.vars` and pass `"env": { "APPS_SCRIPT_URL": "...", "APPS_SCRIPT_SECRET": "..." }` directly in the MCP config.)*

---

## Option 2: Cloudflare Workers Free Tier (Optional — For Remote/Mobile Agents)

```bash
cd apps/mcp-worker

# 1. Authenticate with Cloudflare
npx wrangler login

# 2. Set runtime secrets (never committed to Git)
npx wrangler secret put APPS_SCRIPT_URL
npx wrangler secret put APPS_SCRIPT_SECRET
npx wrangler secret put MCP_AUTH_TOKEN

# 3. Deploy
npx wrangler deploy
```

Endpoint: `POST https://budget-os-mcp.<your-subdomain>.workers.dev/mcp`  
Header: `Authorization: Bearer <MCP_AUTH_TOKEN>`
