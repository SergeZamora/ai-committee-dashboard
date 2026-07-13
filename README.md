# AI Committee Dashboard

A premium three-agent dashboard for:

1. **Value Investor** — current market research, a top-five quality-stock screen, and full stock reports with risk/profitability scoring.
2. **SAS & AML Reviewer** — SAS debugging, optimization, leakage checks, AML feature ideas, and validation tests.
3. **Model Governance Lead** — bank-standard model documentation, evidence-gap analysis, validation readiness, and regulatory mapping.

The application is designed for Netlify, matching a simple deployment workflow while keeping the OpenAI API key securely on the server.

## Important governance update

The U.S. Federal Reserve's **SR 26-2**, issued April 17, 2026, supersedes and replaces SR 11-7 and SR 21-8. The governance agent therefore maps legacy SR 11-7 language while using SR 26-2 as the current U.S. baseline. The app also references the current PRA SS1/23 framework and its five principles.

## Run locally

```bash
cp .env.example .env
# Add your OpenAI API key to .env
npm install
npm run dev
```

Open the local URL printed by Netlify CLI.

## Deploy to Netlify

1. Put this folder in a GitHub repository, or drag/import it into Netlify.
2. In **Site configuration → Environment variables**, add:
   - `OPENAI_API_KEY`
   - Optional: `OPENAI_MODEL` (defaults to `gpt-5.6`)
3. Deploy. Netlify reads `netlify.toml` automatically.

Never put the API key in `public/app.js` or any browser-side file.

## How the agents work

- The investment and governance agents use OpenAI Responses API web search for current, cited research.
- The SAS reviewer does **not** use web search by default, which reduces unnecessary external retrieval when reviewing proprietary code.
- Reports are stored only in browser `localStorage` unless you add a database.
- Uploaded SAS files are read in the browser and sent as text to the server function for analysis.

## Recommended production hardening

Before using this with confidential bank code or data:

- Add authentication and role-based access.
- Add an approved retention policy and server-side audit logging.
- Redact client identifiers, credentials, production data, and personal data.
- Add an enterprise-approved model/provider configuration and data-processing agreement.
- Add rate limits, malware/file checks, and maximum request controls.
- Add a formal human approval step before investment or model-risk decisions.
- Connect an approved market-data provider for deterministic prices and fundamentals; treat web research as supporting evidence, not the system of record.

## Project structure

```text
public/
  index.html
  styles.css
  app.js
netlify/functions/
  agent.js
netlify.toml
package.json
.env.example
```
