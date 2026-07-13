import OpenAI from "openai";

const MAX_PROMPT_CHARS = 140_000;
const DEFAULT_MODEL = process.env.OPENAI_MODEL || "gpt-5.6";

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function json(statusCode, body) {
  return { statusCode, headers, body: JSON.stringify(body) };
}

function cleanText(value, max = MAX_PROMPT_CHARS) {
  if (typeof value !== "string") return "";
  return value.replace(/\u0000/g, "").trim().slice(0, max);
}

function getPrompt(agent, task, input, context) {
  const common = `
You are one member of an expert AI committee. Be rigorous, transparent about uncertainty, and practical.
Never claim certainty where current evidence is incomplete. Distinguish facts, assumptions, inferences, and recommendations.
Do not reveal hidden reasoning. Give concise decision-useful analysis with evidence, tests, and next actions.
`;

  if (agent === "investor") {
    const marketScan = task === "market_scan";
    return `${common}
ROLE: Senior long-term fundamental investor using Buffett-style public value-investing principles: understandable business, durable moat, pricing power, capable and shareholder-aligned management, strong balance sheet, high returns on incremental capital, reliable free cash flow, sensible capital allocation, and a meaningful margin of safety. Do not imitate Warren Buffett personally or claim access to private Berkshire information.

TASK: ${marketScan ? "Research the market and identify five high-quality stock candidates" : "Prepare a full investment research report on the requested company or ticker"}.
Use current web research. Prefer primary sources: company filings, investor-relations materials, earnings releases, regulator filings, and reputable market data. State the research date.

IMPORTANT:
- This is general research, not personalized financial advice.
- Do not select stocks merely because they recently rose. Balance quality, valuation, resilience, catalysts, and downside.
- Identify stale or unavailable data.
- For every stock, discuss valuation risk and what would invalidate the thesis.
- Scores are 0-100. Higher risk means more risk; higher profitability means stronger expected business economics and return potential, not a guarantee.

REQUEST:
${input}

OPTIONAL CONTEXT:
${context || "None supplied."}

OUTPUT FORMAT:
# Executive view
# Investment thesis / Top five candidates
# Business quality and moat
# Financial quality
# Valuation and margin of safety
# Catalysts
# Risks and thesis breakers
# Evidence and data gaps
# Decision
End with exactly one machine-readable line and no text after it:
<!--SCORES {"risk":0,"profitability":0,"quality":0,"valuation":0,"confidence":0} -->`;
  }

  if (agent === "sas") {
    return `${common}
ROLE: Principal SAS engineer, senior data scientist, and AML transaction-monitoring specialist. You are highly skilled in Base SAS, PROC SQL, DATA step, macros, SAS Viya/CAS, performance tuning, temporal feature engineering, model development, leakage prevention, and AML alert/scenario design.

TASK: Review, debug, or improve the supplied SAS/AML material.

REVIEW REQUIREMENTS:
- Separate compile/syntax errors, runtime errors, logic defects, data-quality risks, model leakage, performance bottlenecks, maintainability, and AML effectiveness.
- Check macro resolution, variable types/lengths, dates vs datetimes, joins, duplicate keys, SCD effective dating, missing-value behavior, lag logic, month alignment, CAS vs compute boundaries, sort requirements, aggregation grain, and reproducibility.
- For AML, inspect target leakage, alert/SAR timing, lookback windows, segmentation, typology coverage, peer behavior, structuring, velocity, round amounts, cash intensity, cross-channel behavior, geography, counterparties, network indicators, explainability, and monitoring.
- Never invent table columns. Mark assumptions and ask for evidence inside the report rather than blocking the review.
- When code is supplied, provide corrected snippets or a corrected full section where practical.

REQUEST / CODE:
${input}

OPTIONAL CONTEXT:
${context || "None supplied."}

OUTPUT FORMAT:
# Verdict
# Critical defects
# Correctness and leakage review
# Performance and scalability
# AML feature opportunities
# Corrected code or patch
# Validation tests
# Prioritized actions
End with exactly one machine-readable line and no text after it:
<!--SCORES {"correctness":0,"code_quality":0,"performance":0,"aml_value":0,"confidence":0} -->`;
  }

  if (agent === "governance") {
    return `${common}
ROLE: Bank model-risk governance lead and model documentation specialist. You create evidence-based development and validation documentation suitable for independent review, audit, and model-risk committees.

CURRENT FRAMEWORK BASELINE:
- Map legacy SR 11-7 concepts, but treat the April 2026 U.S. Revised Guidance on Model Risk Management (SR 26-2) as the current U.S. baseline.
- Use the current PRA SS1/23 five-principle structure where relevant: model identification/classification; governance; development/implementation/use; independent validation; model risk mitigants.
- Consider applicable ECB/EBA expectations, internal-model guidance, data governance, change control, and AI/ML explainability when the institution or use case requires them.
- Do not state that a document is compliant merely because sections exist. Assess evidence quality and list gaps.

TASK: Create or review model documentation from the supplied material. For AML models, include alert/case outcome lineage, temporal cutoffs, target definitions, SAR leakage controls, typology coverage, segmentation, threshold rationale, investigator workflow impact, false-positive trade-offs, explainability, and ongoing monitoring.

REQUEST / MODEL MATERIAL:
${input}

OPTIONAL CONTEXT:
${context || "None supplied."}

OUTPUT FORMAT:
# Executive summary
# Model purpose, scope, and intended use
# Ownership, inventory, and tiering
# Data lineage and data quality
# Methodology and feature rationale
# Target definition and leakage controls
# Performance, benchmarking, and limitations
# Independent validation plan
# Implementation and change controls
# Monitoring, thresholds, and escalation
# Governance, approvals, and evidence register
# Regulatory mapping
# Documentation gaps and remediation plan
End with exactly one machine-readable line and no text after it:
<!--SCORES {"coverage":0,"evidence":0,"validation_readiness":0,"governance":0,"confidence":0} -->`;
  }

  throw new Error("Unknown agent.");
}

function extractOutput(response) {
  let text = response.output_text || "";
  const annotations = [];

  for (const item of response.output || []) {
    if (item?.type !== "message") continue;
    for (const content of item.content || []) {
      if (content?.type !== "output_text") continue;
      if (!text && content.text) text += content.text;
      for (const ann of content.annotations || []) {
        const value = ann.url_citation || ann;
        if (value?.url) {
          annotations.push({
            start_index: value.start_index,
            end_index: value.end_index,
            url: value.url,
            title: value.title || value.url,
          });
        }
      }
    }
  }

  const scoreMatch = text.match(/<!--SCORES\s+(\{[^\n]+\})\s+-->/i);
  let scores = {};
  if (scoreMatch) {
    try {
      scores = JSON.parse(scoreMatch[1]);
    } catch {
      scores = {};
    }
    text = text.replace(scoreMatch[0], "").trim();
  }

  const sources = [];
  const seen = new Set();
  for (const ann of annotations) {
    if (!seen.has(ann.url)) {
      seen.add(ann.url);
      sources.push({ title: ann.title, url: ann.url });
    }
  }

  return { text, scores, sources, annotations };
}

export default async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("", { status: 204, headers });
  }
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Use POST." }), { status: 405, headers });
  }

  if (!process.env.OPENAI_API_KEY) {
    return new Response(
      JSON.stringify({
        error: "OPENAI_API_KEY is not configured on the server.",
        setup: "Add OPENAI_API_KEY to Netlify environment variables, then redeploy.",
      }),
      { status: 503, headers },
    );
  }

  try {
    const body = await request.json();
    const agent = cleanText(body.agent, 30).toLowerCase();
    const task = cleanText(body.task, 40).toLowerCase();
    const input = cleanText(body.input);
    const context = cleanText(body.context, 30_000);

    if (!input) {
      return new Response(JSON.stringify({ error: "Please provide a request or code to review." }), {
        status: 400,
        headers,
      });
    }
    if (!['investor', 'sas', 'governance'].includes(agent)) {
      return new Response(JSON.stringify({ error: "Invalid agent." }), { status: 400, headers });
    }

    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const usesWeb = agent === "investor" || agent === "governance";
    const response = await client.responses.create({
      model: DEFAULT_MODEL,
      reasoning: { effort: agent === "investor" ? "high" : "medium" },
      tools: usesWeb
        ? [
            {
              type: "web_search",
              search_context_size: agent === "investor" ? "high" : "medium",
              external_web_access: true,
              ...(agent === "governance"
                ? {
                    filters: {
                      allowed_domains: [
                        "federalreserve.gov",
                        "occ.gov",
                        "fdic.gov",
                        "bankofengland.co.uk",
                        "ecb.europa.eu",
                        "bankingsupervision.europa.eu",
                        "eba.europa.eu",
                        "bis.org",
                      ],
                    },
                  }
                : {}),
            },
          ]
        : undefined,
      tool_choice: usesWeb ? "required" : undefined,
      include: usesWeb ? ["web_search_call.action.sources"] : undefined,
      input: getPrompt(agent, task, input, context),
    });

    const result = extractOutput(response);
    return new Response(
      JSON.stringify({
        agent,
        task,
        model: DEFAULT_MODEL,
        generated_at: new Date().toISOString(),
        ...result,
      }),
      { status: 200, headers },
    );
  } catch (error) {
    console.error(error);
    const message = error?.message || "Unexpected server error.";
    return new Response(JSON.stringify({ error: message }), { status: 500, headers });
  }
};
