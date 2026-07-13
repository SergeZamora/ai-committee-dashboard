const API_URL = "/api/agent";
const HISTORY_KEY = "aiCommitteeReportsV1";

const state = {
  view: "overview",
  investMode: "market_scan",
  govMode: "create",
  committeeAgents: new Set(["investor", "sas", "governance"]),
};

const titles = {
  overview: ["COMMITTEE WORKSPACE", "Executive overview"],
  investor: ["AGENT 01", "Value investor"],
  sas: ["AGENT 02", "SAS & AML reviewer"],
  governance: ["AGENT 03", "Model governance"],
  committee: ["MULTI-AGENT REVIEW", "Committee room"],
  history: ["LOCAL WORKSPACE", "Saved reports"],
};

const agentMeta = {
  investor: { initials: "VI", name: "Value Investor", accent: "var(--green)" },
  sas: { initials: "SA", name: "SAS & AML Reviewer", accent: "var(--blue)" },
  governance: { initials: "MG", name: "Model Governance Lead", accent: "var(--gold)" },
};

const samples = {
  investor: "Find five high-quality companies in the US and Europe with durable competitive advantages, strong free cash flow, manageable debt, disciplined capital allocation, and valuations that can support attractive long-term returns. Avoid speculative pre-profit companies and explain what would invalidate each thesis.",
  sas: `%macro build_lags(run_month=);\nproc sql;\n  create table work.party_lags as\n  select a.party_number, a.rundate1,\n         b.total_cash_amt as lagamt1,\n         c.total_cash_amt as lagamt2\n  from work.current_month a\n  left join perm.history b\n    on a.party_number=b.party_number\n   and b.rundate1=a.rundate1-1\n  left join perm.history c\n    on a.party_number=c.party_number\n   and c.rundate1=a.rundate1-2;\nquit;\n%mend;\n\n/* Review month arithmetic, duplicate risks, missing months, and AML leakage. */`,
  governance: "Document an AML alert-prioritization model with one row per alerted party per scoring month. The model predicts productive alerts using prior full-month transaction features, alert and scenario context, party/account attributes, and historical behavior. Current-month labels must be excluded from all historical features. The model will be implemented in SAS Viya and used to rank alerts for investigator review, not automatically close alerts.",
};

function $(id) { return document.getElementById(id); }
function escapeHtml(value = "") {
  return value.replace(/[&<>'"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[ch]));
}
function escapeAttr(value = "") { return escapeHtml(value).replace(/`/g, "&#96;"); }

function navigate(view) {
  state.view = view;
  document.querySelectorAll(".view").forEach(el => el.classList.toggle("active", el.id === `view-${view}`));
  document.querySelectorAll(".nav-item").forEach(el => el.classList.toggle("active", el.dataset.view === view));
  $("pageEyebrow").textContent = titles[view][0];
  $("pageTitle").textContent = titles[view][1];
  $("sidebar").classList.remove("open");
  if (view === "history") renderHistory();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-view]").forEach(btn => btn.addEventListener("click", () => navigate(btn.dataset.view)));
document.querySelectorAll("[data-go]").forEach(btn => btn.addEventListener("click", () => navigate(btn.dataset.go)));
$("mobileMenu").addEventListener("click", () => $("sidebar").classList.toggle("open"));
$("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("light");
  localStorage.setItem("aiCommitteeTheme", document.body.classList.contains("light") ? "light" : "dark");
});
if (localStorage.getItem("aiCommitteeTheme") === "light") document.body.classList.add("light");

function setMode(selector, callback) {
  document.querySelectorAll(selector).forEach(btn => btn.addEventListener("click", () => {
    document.querySelectorAll(selector).forEach(x => x.classList.remove("active"));
    btn.classList.add("active");
    callback(btn);
  }));
}
setMode("[data-invest-mode]", btn => {
  state.investMode = btn.dataset.investMode;
  $("investInput").placeholder = state.investMode === "market_scan"
    ? "Example: Find five high-quality global stocks with durable moats, strong free cash flow, sensible valuation, and a 5+ year horizon."
    : "Example: Produce a full report on Microsoft (MSFT), including moat, financial quality, valuation, catalysts, risks, and final scores.";
});
setMode("[data-gov-mode]", btn => { state.govMode = btn.dataset.govMode; });

document.querySelectorAll("[data-sample]").forEach(btn => btn.addEventListener("click", () => {
  const type = btn.dataset.sample;
  if (type === "investor") $("investInput").value = samples.investor;
  if (type === "sas") $("sasInput").value = samples.sas;
  if (type === "governance") $("govInput").value = samples.governance;
}));

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2500);
}

function setLoading(container, title) {
  container.innerHTML = `<div class="loading-state"><div class="loader"></div><h3>${escapeHtml(title)}</h3><p>Reviewing evidence and preparing the scorecard…</p></div>`;
}

function setApiStatus(ok, text) {
  const pill = document.querySelector(".status-pill");
  pill.classList.toggle("error", !ok);
  $("apiStatus").textContent = text;
}

function humanDate(value) {
  try { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
  catch { return value || ""; }
}

function scoreLabel(key) {
  return key.replaceAll("_", " ").replace(/\b\w/g, m => m.toUpperCase());
}

function inlineMarkdown(text) {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (_, label, url) => `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function renderMarkdown(source = "") {
  const codeBlocks = [];
  let text = source.replace(/```([^\n]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const token = `@@CODEBLOCK${codeBlocks.length}@@`;
    codeBlocks.push(`<pre><code data-lang="${escapeAttr(lang.trim())}">${escapeHtml(code.trim())}</code></pre>`);
    return token;
  });
  text = escapeHtml(text);
  const lines = text.split(/\r?\n/);
  let html = "";
  let list = null;
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { closeList(); continue; }
    const codeToken = line.trim().match(/^@@CODEBLOCK(\d+)@@$/);
    if (codeToken) { closeList(); html += codeBlocks[Number(codeToken[1])]; continue; }
    const heading = line.match(/^(#{1,3})\s+(.+)/);
    if (heading) { closeList(); const level = heading[1].length; html += `<h${level}>${inlineMarkdown(heading[2])}</h${level}>`; continue; }
    const bullet = line.match(/^[-*]\s+(.+)/);
    if (bullet) { if (list !== "ul") { closeList(); list = "ul"; html += "<ul>"; } html += `<li>${inlineMarkdown(bullet[1])}</li>`; continue; }
    const ordered = line.match(/^\d+[.)]\s+(.+)/);
    if (ordered) { if (list !== "ol") { closeList(); list = "ol"; html += "<ol>"; } html += `<li>${inlineMarkdown(ordered[1])}</li>`; continue; }
    closeList();
    html += `<p>${inlineMarkdown(line)}</p>`;
  }
  closeList();
  return html;
}

function renderReport(data, container, { compact = false } = {}) {
  const meta = agentMeta[data.agent] || agentMeta.governance;
  const scores = Object.entries(data.scores || {}).filter(([, value]) => Number.isFinite(Number(value)));
  const sourceHtml = (data.sources || []).length ? `
    <div class="sources"><h4>Sources consulted</h4>${data.sources.map((source, i) => `<a href="${escapeAttr(source.url)}" target="_blank" rel="noopener noreferrer">${i + 1}. ${escapeHtml(source.title || source.url)}</a>`).join("")}</div>` : "";

  container.innerHTML = `
    <div class="report-header">
      <div class="report-agent"><div class="agent-avatar small" style="color:${meta.accent}">${meta.initials}</div><div><h3>${meta.name}</h3><span>${escapeHtml(data.model || "AI model")}</span></div></div>
      <div class="report-meta">${humanDate(data.generated_at)}<br>${data.task ? escapeHtml(data.task.replaceAll("_", " ")) : "Committee review"}</div>
    </div>
    ${scores.length ? `<div class="score-grid">${scores.map(([key, value]) => {
      const n = Math.max(0, Math.min(100, Number(value)));
      return `<div class="score-card"><span>${scoreLabel(key)}</span><strong>${Math.round(n)}</strong><div class="score-bar"><i style="width:${n}%"></i></div></div>`;
    }).join("")}</div>` : ""}
    ${compact ? "" : `<div class="report-actions"><button data-copy-report>Copy report</button><button data-save-report>Save report</button></div>`}
    <article class="report-body">${renderMarkdown(data.text || "No report returned.")}</article>
    ${sourceHtml}`;

  if (!compact) {
    container.querySelector("[data-copy-report]")?.addEventListener("click", async () => {
      await navigator.clipboard.writeText(data.text || "");
      showToast("Report copied");
    });
    container.querySelector("[data-save-report]")?.addEventListener("click", () => saveReport(data));
  }
}

function renderError(container, error) {
  const message = typeof error === "string" ? error : (error?.message || "Unexpected error");
  container.innerHTML = `<div class="error-card"><h3>Could not complete the review</h3><p>${escapeHtml(message)}</p><p>For a new deployment, add <code>OPENAI_API_KEY</code> in Netlify environment variables and redeploy.</p></div>`;
}

async function callAgent(payload) {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  setApiStatus(true, "Live agents ready");
  return data;
}

function makeContext(parts) { return parts.filter(Boolean).join("\n"); }

$("runInvestor").addEventListener("click", async () => {
  const input = $("investInput").value.trim();
  if (!input) return showToast("Add a market or stock request first");
  const button = $("runInvestor");
  const container = $("investorResult");
  button.disabled = true;
  setLoading(container, state.investMode === "market_scan" ? "Screening the market" : "Building the stock report");
  try {
    const data = await callAgent({
      agent: "investor",
      task: state.investMode,
      input,
      context: makeContext([
        `Investment universe: ${$("investUniverse").value}`,
        `Time horizon: ${$("investHorizon").value}`,
        $("investContext").value.trim(),
      ]),
    });
    renderReport(data, container);
  } catch (error) {
    setApiStatus(false, "Configuration needed");
    renderError(container, error);
  } finally { button.disabled = false; }
});

$("runSas").addEventListener("click", async () => {
  const input = $("sasInput").value.trim();
  if (!input) return showToast("Paste SAS code, a log, or a review request first");
  const button = $("runSas");
  const container = $("sasResult");
  button.disabled = true;
  setLoading(container, "Reviewing SAS and AML logic");
  try {
    const focuses = [
      $("focusLeakage").checked && "Focus: leakage and temporal alignment",
      $("focusPerformance").checked && "Focus: performance and CAS efficiency",
      $("focusFeatures").checked && "Focus: AML feature opportunities",
    ];
    const data = await callAgent({
      agent: "sas",
      task: "code_review",
      input,
      context: makeContext([$("sasContext").value.trim(), ...focuses]),
    });
    renderReport(data, container);
  } catch (error) {
    setApiStatus(false, "Configuration needed");
    renderError(container, error);
  } finally { button.disabled = false; }
});

$("runGovernance").addEventListener("click", async () => {
  const input = $("govInput").value.trim();
  if (!input) return showToast("Add model material first");
  const button = $("runGovernance");
  const container = $("governanceResult");
  button.disabled = true;
  setLoading(container, state.govMode === "create" ? "Drafting the model governance pack" : "Assessing documentation gaps");
  try {
    const data = await callAgent({
      agent: "governance",
      task: state.govMode === "create" ? "create_documentation" : "gap_assessment",
      input,
      context: makeContext([
        `Model type: ${$("govModelType").value}`,
        `Primary framework: ${$("govJurisdiction").value}`,
        $("govContext").value.trim(),
      ]),
    });
    renderReport(data, container);
  } catch (error) {
    setApiStatus(false, "Configuration needed");
    renderError(container, error);
  } finally { button.disabled = false; }
});

// File handling
const fileInput = $("sasFile");
const drop = $("sasDrop");
$("browseSas").addEventListener("click", e => { e.stopPropagation(); fileInput.click(); });
drop.addEventListener("click", () => fileInput.click());
["dragenter", "dragover"].forEach(type => drop.addEventListener(type, e => { e.preventDefault(); drop.classList.add("drag"); }));
["dragleave", "drop"].forEach(type => drop.addEventListener(type, e => { e.preventDefault(); drop.classList.remove("drag"); }));
drop.addEventListener("drop", e => handleFile(e.dataTransfer.files?.[0]));
fileInput.addEventListener("change", () => handleFile(fileInput.files?.[0]));
async function handleFile(file) {
  if (!file) return;
  if (file.size > 1_500_000) return showToast("Please use a text file under 1.5 MB");
  const text = await file.text();
  $("sasInput").value = text.slice(0, 140000);
  $("sasFileChip").textContent = `${file.name} · ${(file.size / 1024).toFixed(1)} KB`;
  $("sasFileChip").classList.remove("hidden");
  showToast("File loaded into the reviewer");
}

// Committee room

document.querySelectorAll("[data-agent-toggle]").forEach(toggle => toggle.addEventListener("click", () => {
  const agent = toggle.dataset.agentToggle;
  if (state.committeeAgents.has(agent)) state.committeeAgents.delete(agent); else state.committeeAgents.add(agent);
  toggle.classList.toggle("active", state.committeeAgents.has(agent));
}));

$("runCommittee").addEventListener("click", async () => {
  const input = $("committeeInput").value.trim();
  if (!input) return showToast("Add a committee decision or proposal first");
  const agents = [...state.committeeAgents];
  if (!agents.length) return showToast("Select at least one committee member");
  const context = $("committeeContext").value.trim();
  const container = $("committeeResults");
  const button = $("runCommittee");
  button.disabled = true;
  container.innerHTML = agents.map(agent => `<div class="result-panel" id="committee-${agent}"><div class="loading-state"><div class="loader"></div><h3>${agentMeta[agent].name}</h3><p>Preparing an independent challenge…</p></div></div>`).join("");

  await Promise.all(agents.map(async agent => {
    const target = $(`committee-${agent}`);
    try {
      const lensContext = makeContext([
        "This is a committee challenge. Focus on your specialist lens, identify approval blockers, and give a clear recommendation.",
        context,
      ]);
      const data = await callAgent({ agent, task: "committee_review", input, context: lensContext });
      renderReport(data, target, { compact: true });
      saveReport(data, false);
    } catch (error) { renderError(target, error); }
  }));
  button.disabled = false;
  updateHistoryCount();
});

function getHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); }
  catch { return []; }
}
function saveReport(data, notify = true) {
  const history = getHistory();
  const record = { ...data, saved_at: new Date().toISOString(), id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}` };
  history.unshift(record);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 60)));
  updateHistoryCount();
  if (notify) showToast("Report saved in this browser");
}
function updateHistoryCount() { $("historyCount").textContent = getHistory().length; }
function renderHistory() {
  const history = getHistory();
  const grid = $("historyGrid");
  if (!history.length) {
    grid.innerHTML = `<div class="empty-state wide"><div class="empty-icon">↺</div><h3>No saved reports</h3><p>Use “Save report” after an agent review. Committee-room outputs are saved automatically.</p></div>`;
    return;
  }
  grid.innerHTML = history.map(item => {
    const meta = agentMeta[item.agent] || agentMeta.governance;
    const firstLine = (item.text || "Report").replace(/^#+\s*/gm, "").split("\n").find(Boolean) || "Saved report";
    return `<article class="history-card" data-history-id="${escapeAttr(item.id)}">
      <div class="history-card-top"><div class="agent-avatar" style="color:${meta.accent}">${meta.initials}</div><time>${humanDate(item.saved_at || item.generated_at)}</time></div>
      <h3>${escapeHtml(firstLine.slice(0, 90))}</h3>
      <p>${escapeHtml((item.text || "").slice(0, 320))}</p>
      <footer><span>${meta.name}</span><span>Open report →</span></footer>
    </article>`;
  }).join("");
  grid.querySelectorAll("[data-history-id]").forEach(card => card.addEventListener("click", () => {
    const item = history.find(x => x.id === card.dataset.historyId);
    if (!item) return;
    navigate(item.agent === "investor" ? "investor" : item.agent === "sas" ? "sas" : "governance");
    const target = item.agent === "investor" ? $("investorResult") : item.agent === "sas" ? $("sasResult") : $("governanceResult");
    renderReport(item, target);
  }));
}
$("clearHistory").addEventListener("click", () => {
  localStorage.removeItem(HISTORY_KEY);
  renderHistory();
  updateHistoryCount();
  showToast("Saved reports cleared");
});

updateHistoryCount();
