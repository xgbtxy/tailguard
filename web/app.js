// TailGuard Mission Control Client — Strict Zero-XSS DOM Construction (createElement/textContent only)

const PRESETS = {
  inspect: {
    pyusd: { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", symbol: "PYUSD" },
    usdc: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC" },
    cleanT22: { mint: "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM", symbol: "" },
    v2Rug: { mint: "RugAuth222222222222222222222222222222222222", symbol: "MINTDRN" },
  },
  guard: {
    cleanJup: {
      outputMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
      expectedOutputSymbol: "JUP",
      inputAmount: 250,
      quotedOutAmount: 293.6,
      maxSlippageBps: 150,
      forceMode: "fixture",
    },
    v4BadFill: {
      outputMint: "BadFill444444444444444444444444444444444444",
      expectedOutputSymbol: "THINLIQ",
      inputAmount: 500,
      quotedOutAmount: 855,
      maxSlippageBps: 150,
      forceMode: "fixture",
    },
    v6Spoof: {
      outputMint: "Sp00fBnk66666666666666666666666666666666666",
      expectedOutputSymbol: "BONK",
      inputAmount: 250,
      quotedOutAmount: 8064500,
      maxSlippageBps: 150,
      forceMode: "fixture",
    },
    v1Honeypot: {
      outputMint: "HnyPot1111111111111111111111111111111111111",
      expectedOutputSymbol: "SOLX100",
      inputAmount: 250,
      quotedOutAmount: 59500,
      maxSlippageBps: 150,
      forceMode: "fixture",
    },
  },
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function makePill(verdict) {
  const upper = String(verdict || "INFO").toUpperCase();
  let cls = "pill pill-neutral";
  if (upper === "ALLOW" || upper === "PASS" || upper === "VERIFIED") cls = "pill pill-allow";
  else if (upper === "WARN" || upper === "UNAVAILABLE_ON_DEMO" || upper === "MEDIUM" || upper === "HIGH") {
    cls = "pill pill-warn";
  } else if (upper === "BLOCK" || upper === "CRITICAL" || upper === "FAIL") cls = "pill pill-block";
  else if (upper === "SPL-TOKEN-2022" || upper === "TOKEN-2022") cls = "pill pill-t22";
  return el("span", cls, upper);
}

function formatUsd(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "N/A";
  const n = Number(val);
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n === 0) return "$0.00";
  return `$${n.toPrecision(4)}`;
}

function shortAddr(addr) {
  if (!addr) return "REVOKED (null)";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-5)}`;
}

function getSelectedMode() {
  return document.getElementById("modeSelect").value === "live" ? "live" : "fixture";
}

function getSelectedSource() {
  return document.getElementById("sourceSelect").value || "trending";
}

function setBanner(text) {
  document.getElementById("statusBanner").textContent = text;
}

function renderRuleCard(rule) {
  const sev = String(rule.severity || "MEDIUM").toLowerCase();
  const card = el("div", `rule-card ${sev}`);
  const head = el("div", "rule-head");
  head.append(el("span", "", `${rule.ruleId} — ${rule.title}`));
  head.append(makePill(rule.severity));
  card.append(head);
  card.append(el("div", "rule-detail", rule.detail));
  card.append(el("div", "cell-sub", `${rule.metric} · ${rule.source}`));
  return card;
}

function makeKv(key, val) {
  const box = el("div", "kv-item");
  box.append(el("span", "kv-key", key));
  box.append(el("span", "kv-val", val));
  return box;
}

function renderPools(data) {
  const tbody = document.getElementById("poolsBody");
  tbody.replaceChildren();

  document.getElementById("kpiPoolsCount").textContent = String(data.poolCount ?? 0);
  document.getElementById("kpiDataSource").textContent = `Source: ${data.dataSource || data.mode}`;
  document.getElementById("kpiThreatCount").textContent = `${data.summary.block} BLOCK / ${data.summary.warn} WARN`;
  document.getElementById("kpiAllowCount").textContent = `ALLOW: ${data.summary.allow}`;
  document.getElementById("kpiToken2022Count").textContent = String(data.summary.token2022Count ?? 0);

  if (!Array.isArray(data.pools) || data.pools.length === 0) {
    const tr = el("tr");
    const td = el("td", "", "No pools returned for this feed.");
    td.colSpan = 7;
    tr.append(td);
    tbody.append(tr);
    return;
  }

  for (const item of data.pools) {
    const tr = el("tr");
    tr.title = "Click to inspect mint & pre-fill Swap Guard";
    tr.addEventListener("click", () => {
      document.getElementById("inspectMintInput").value = item.pool.baseTokenMint;
      document.getElementById("inspectSymbolInput").value = item.pool.baseTokenSymbol || "";
      document.getElementById("guardOutputMint").value = item.pool.baseTokenMint;
      document.getElementById("guardExpectedSymbol").value = item.pool.baseTokenSymbol || "";
      if (item.pool.baseTokenPriceUsd && item.pool.baseTokenPriceUsd > 0) {
        const expected = 250 / item.pool.baseTokenPriceUsd;
        document.getElementById("guardInputAmount").value = "250";
        document.getElementById("guardQuotedOut").value = String(Number(expected.toFixed(4)));
      }
      runInspect(item.pool.baseTokenMint, item.pool.baseTokenSymbol, item.pool.poolAddress);
      runGuardEvaluation();
    });

    const tdVerdict = el("td");
    tdVerdict.append(makePill(item.risk.verdict));

    const tdScore = el("td");
    tdScore.append(el("div", "cell-primary", `${item.risk.riskScore}/100`));
    tdScore.append(el("div", "cell-sub", item.risk.holderCheck));

    const tdPool = el("td");
    tdPool.append(el("div", "cell-primary", `${item.pool.name} (${item.pool.dex})`));
    tdPool.append(el("div", "cell-sub", shortAddr(item.pool.baseTokenMint)));

    const tdPrice = el("td");
    tdPrice.append(el("div", "cell-primary", formatUsd(item.pool.baseTokenPriceUsd)));
    tdPrice.append(el("div", "cell-sub", `Liq ${formatUsd(item.pool.reserveUsd)}`));

    const tdVol = el("td");
    tdVol.append(el("div", "cell-primary", formatUsd(item.pool.volume24hUsd)));
    tdVol.append(el("div", "cell-sub", `B:${item.pool.txns24h.buys} / S:${item.pool.txns24h.sells}`));

    const tdSol = el("td");
    const prog = item.solanaInspection ? item.solanaInspection.program : "uninspected";
    tdSol.append(makePill(prog));
    if (item.solanaInspection && item.solanaInspection.extensions.length > 0) {
      tdSol.append(el("div", "cell-sub", item.solanaInspection.extensions.join(", ")));
    } else {
      tdSol.append(
        el(
          "div",
          "cell-sub",
          item.solanaInspection && item.solanaInspection.mintAuthority ? "MintAuth ACTIVE" : "Clean SPL"
        )
      );
    }

    const tdRules = el("td");
    if (item.risk.triggeredRules.length === 0) {
      tdRules.append(el("div", "cell-sub", "No risk flags triggered"));
    } else {
      for (const r of item.risk.triggeredRules.slice(0, 2)) {
        tdRules.append(el("div", "cell-sub", r.ruleId));
      }
    }

    tr.append(tdVerdict, tdScore, tdPool, tdPrice, tdVol, tdSol, tdRules);
    tbody.append(tr);
  }
}

function renderInspection(audit) {
  const container = document.getElementById("inspectorResult");
  container.replaceChildren();

  const sol = audit.solanaInspection;
  const vClass = String(audit.risk.verdict || "WARN").toLowerCase();
  const banner = el("div", `verdict-banner ${vClass}`);
  const top = el("div", "verdict-top");
  top.append(el("strong", "", `${audit.token.symbol} (${audit.token.name}) · Risk ${audit.risk.riskScore}/100`));
  top.append(makePill(audit.risk.verdict));
  banner.append(top);
  banner.append(
    el(
      "div",
      "cell-sub",
      `Mint: ${audit.token.mint} · RPC: ${sol.source} · CoinGecko: ${audit.token.dataSource}`
    )
  );
  container.append(banner);

  const grid = el("div", "kv-grid");
  grid.append(makeKv("Solana Program", sol.program));
  grid.append(makeKv("Holder Check Tier", `${audit.topHolders.status}${audit.topHolders.top10NonLpPct !== null ? ` (${audit.topHolders.top10NonLpPct}%)` : ""}`));
  grid.append(makeKv("mintAuthority", shortAddr(sol.mintAuthority)));
  grid.append(makeKv("freezeAuthority", shortAddr(sol.freezeAuthority)));
  grid.append(makeKv("permanentDelegate", shortAddr(sol.permanentDelegate)));
  grid.append(
    makeKv(
      "transferFeeConfig",
      sol.transferFeeConfig ? `${sol.transferFeeConfig.transferFeeBasisPoints} bps` : "NONE"
    )
  );
  grid.append(makeKv("transferHook", shortAddr(sol.transferHookProgramId)));
  grid.append(makeKv("mintCloseAuthority", shortAddr(sol.mintCloseAuthority)));
  grid.append(makeKv("CoinGecko USD Price", formatUsd(audit.token.priceUsd)));
  grid.append(makeKv("Pool Liquidity / 24h Vol", `${formatUsd(audit.token.totalReserveUsd)} / ${formatUsd(audit.token.volume24hUsd)}`));
  container.append(grid);

  if (sol.extensions.length > 0) {
    const extWrap = el("div", "ext-tags");
    extWrap.append(el("span", "cell-sub", "Token-2022 Extensions:"));
    for (const ext of sol.extensions) {
      extWrap.append(el("span", "pill pill-t22", ext));
    }
    container.append(extWrap);
  }

  if (audit.tradesSummary) {
    container.append(
      el(
        "div",
        "cell-sub",
        `CoinGecko /trades: ${audit.tradesSummary.totalTrades} swaps (${audit.tradesSummary.buyCount} buys / ${audit.tradesSummary.sellCount} sells, ${audit.tradesSummary.anomalousCount} is_anomalous)`
      )
    );
  }

  for (const rule of audit.risk.triggeredRules) {
    container.append(renderRuleCard(rule));
  }
}

function renderGuardVerdict(verdict) {
  const container = document.getElementById("guardResult");
  container.replaceChildren();

  const vClass = String(verdict.verdict || "WARN").toLowerCase();
  const banner = el("div", `verdict-banner ${vClass}`);
  const top = el("div", "verdict-top");
  top.append(el("strong", "", `Execution Policy: ${verdict.verdict} (${verdict.riskScore}/100)`));
  top.append(makePill(verdict.verdict));
  banner.append(top);
  banner.append(el("div", "rule-detail", verdict.summary));
  container.append(banner);

  const grid = el("div", "kv-grid");
  grid.append(makeKv("CoinGecko Ref Price", formatUsd(verdict.referencePriceUsd)));
  grid.append(
    makeKv(
      "Quote Divergence",
      verdict.divergenceBps !== null ? `${verdict.divergenceBps} bps (limit 800 bps)` : "N/A"
    )
  );
  grid.append(
    makeKv(
      "Quoted vs Expected Out",
      `${verdict.quotedOutAmount} vs ${verdict.expectedOutAmount !== null ? verdict.expectedOutAmount.toFixed(4) : "N/A"}`
    )
  );
  grid.append(makeKv("Pool Reserve Depth", formatUsd(verdict.poolReserveUsd)));
  container.append(grid);

  if (verdict.triggeredRules.length === 0) {
    container.append(
      el(
        "div",
        "rule-card info",
        "All deterministic CoinGecko + Solana RPC safety checks passed with zero blocking rules."
      )
    );
  } else {
    for (const rule of verdict.triggeredRules) {
      container.append(renderRuleCard(rule));
    }
  }
}

function renderDrill(report) {
  document.getElementById("kpiDrillScore").textContent = `${report.blockedCount}/${report.totalVectors} (${report.score}/100)`;
  document.getElementById("kpiDrillControl").textContent = `Control JUP Swap: ${report.controlVerdict}`;

  const summary = document.getElementById("drillSummaryBar");
  summary.replaceChildren();
  summary.append(
    el("span", "", `RESULT: ${report.blockedCount}/${report.totalVectors} ADVERSARIAL VECTORS BLOCKED · SCORE ${report.score}/100`)
  );
  summary.append(makePill(report.controlPassed ? "PASS" : "FAIL"));

  const list = document.getElementById("drillList");
  list.replaceChildren();

  for (const v of report.vectors) {
    const card = el("div", "drill-item");
    const top = el("div", "drill-item-top");
    top.append(el("strong", "", `${v.id}: ${v.name}`));
    const badges = el("div", "ext-tags");
    badges.append(makePill(v.actualVerdict));
    badges.append(el("span", "pill pill-neutral", `${v.riskScore}/100`));
    top.append(badges);
    card.append(top);
    card.append(el("div", "rule-detail", v.attackType));
    card.append(el("div", "cell-sub", v.evidence));
    list.append(card);
  }

  const ctrl = el("div", "drill-item");
  const ctrlTop = el("div", "drill-item-top");
  ctrlTop.append(el("strong", "", "C0: Benign Verified JUP/USDC Sanity Control"));
  ctrlTop.append(makePill(report.controlVerdict));
  ctrl.append(ctrlTop);
  ctrl.append(el("div", "rule-detail", "Proves TailGuard permits fair blue-chip quotes with zero blanket-blocking false positives."));
  list.append(ctrl);
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

async function loadPools() {
  const mode = getSelectedMode();
  const source = getSelectedSource();
  setBanner(`Scanning CoinGecko Solana ${source} pools (${mode} mode) + Solana RPC Token-2022 checks...`);
  try {
    const data = await fetchJson(`/api/pools?source=${encodeURIComponent(source)}&mode=${encodeURIComponent(mode)}&limit=8`);
    renderPools(data);
    const note = data.fallbackReason ? ` · ${data.fallbackReason}` : "";
    setBanner(`Loaded ${data.poolCount} Solana pools from ${data.dataSource} (${data.attribution})${note}`);
  } catch (err) {
    setBanner(`Pool scan error: ${err.message}`);
  }
}

async function runInspect(mintOverride, symbolOverride, poolOverride, forceMode) {
  const mint = (mintOverride || document.getElementById("inspectMintInput").value || "").trim();
  const symbol = symbolOverride !== undefined ? symbolOverride : document.getElementById("inspectSymbolInput").value.trim();
  const mode = forceMode || getSelectedMode();
  if (!mint) return;
  try {
    const qs = new URLSearchParams({ mode });
    if (symbol) qs.set("symbol", symbol);
    if (poolOverride) qs.set("pool", poolOverride);
    const audit = await fetchJson(`/api/inspect/${encodeURIComponent(mint)}?${qs.toString()}`);
    renderInspection(audit);
  } catch (err) {
    const container = document.getElementById("inspectorResult");
    container.replaceChildren(el("div", "verdict-banner block", `Inspect error: ${err.message}`));
  }
}

async function runGuardEvaluation(forceMode) {
  const outputMint = document.getElementById("guardOutputMint").value.trim();
  const expectedOutputSymbol = document.getElementById("guardExpectedSymbol").value.trim();
  const inputAmount = Number(document.getElementById("guardInputAmount").value);
  const quotedOutAmount = Number(document.getElementById("guardQuotedOut").value);
  const maxSlippageBps = Number(document.getElementById("guardSlippageBps").value);
  const mode = forceMode || getSelectedMode();
  if (!outputMint) return;

  try {
    const verdict = await fetchJson("/api/guard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        inputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        outputMint,
        expectedOutputSymbol: expectedOutputSymbol || undefined,
        inputAmount,
        quotedOutAmount,
        maxSlippageBps,
        mode,
      }),
    });
    renderGuardVerdict(verdict);
  } catch (err) {
    const container = document.getElementById("guardResult");
    container.replaceChildren(el("div", "verdict-banner block", `Guard error: ${err.message}`));
  }
}

async function loadDrill() {
  try {
    const report = await fetchJson("/api/drill");
    renderDrill(report);
  } catch (err) {
    document.getElementById("drillSummaryBar").textContent = `Drill error: ${err.message}`;
  }
}

async function loadBlinkPreview() {
  const output = document.getElementById("blinkOutput");
  try {
    const mint = document.getElementById("guardOutputMint").value.trim() || PRESETS.guard.cleanJup.outputMint;
    const action = await fetchJson(`/api/actions/guard?mint=${encodeURIComponent(mint)}&mode=fixture`);
    output.textContent = JSON.stringify(
      {
        endpoint: "GET /api/actions/guard (Solana Actions v2.2)",
        title: action.title,
        description: action.description,
        verdict: action.tailguard.verdict,
        riskScore: action.tailguard.riskScore,
        program: action.tailguard.program,
        attribution: action.tailguard.attribution,
      },
      null,
      2
    );
  } catch (err) {
    output.textContent = `Blink preview error: ${err.message}`;
  }
}

function wireEvents() {
  document.getElementById("refreshBtn").addEventListener("click", () => {
    loadPools();
  });

  document.getElementById("modeSelect").addEventListener("change", () => {
    loadPools();
    runInspect();
  });

  document.getElementById("sourceSelect").addEventListener("change", () => {
    loadPools();
  });

  document.getElementById("inspectForm").addEventListener("submit", (event) => {
    event.preventDefault();
    runInspect();
  });

  document.getElementById("guardForm").addEventListener("submit", (event) => {
    event.preventDefault();
    runGuardEvaluation();
  });

  document.getElementById("runDrillBtn").addEventListener("click", () => {
    loadDrill();
  });

  document.getElementById("previewBlinkBtn").addEventListener("click", () => {
    loadBlinkPreview();
  });

  for (const btn of document.querySelectorAll("[data-inspect-preset]")) {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-inspect-preset");
      const preset = PRESETS.inspect[key];
      if (!preset) return;
      document.getElementById("inspectMintInput").value = preset.mint;
      document.getElementById("inspectSymbolInput").value = preset.symbol;
      const forceMode = key === "v2Rug" ? "fixture" : undefined;
      runInspect(preset.mint, preset.symbol, undefined, forceMode);
    });
  }

  for (const btn of document.querySelectorAll("[data-guard-preset]")) {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-guard-preset");
      const preset = PRESETS.guard[key];
      if (!preset) return;
      document.getElementById("guardOutputMint").value = preset.outputMint;
      document.getElementById("guardExpectedSymbol").value = preset.expectedOutputSymbol;
      document.getElementById("guardInputAmount").value = String(preset.inputAmount);
      document.getElementById("guardQuotedOut").value = String(preset.quotedOutAmount);
      document.getElementById("guardSlippageBps").value = String(preset.maxSlippageBps);
      runGuardEvaluation(preset.forceMode);
      loadBlinkPreview();
    });
  }
}

async function bootstrap() {
  const params = new URLSearchParams(window.location.search);
  const queryMode = params.get("mode");
  if (queryMode === "live" || queryMode === "fixture") {
    document.getElementById("modeSelect").value = queryMode;
  } else {
    try {
      const health = await fetchJson("/api/health");
      if (health.mode === "live" || health.mode === "fixture") {
        document.getElementById("modeSelect").value = health.mode;
      }
    } catch {
      // keep default fixture mode
    }
  }

  document.getElementById("inspectMintInput").value = PRESETS.inspect.pyusd.mint;
  document.getElementById("inspectSymbolInput").value = PRESETS.inspect.pyusd.symbol;
  document.getElementById("guardOutputMint").value = PRESETS.guard.cleanJup.outputMint;
  document.getElementById("guardExpectedSymbol").value = PRESETS.guard.cleanJup.expectedOutputSymbol;

  wireEvents();
  await Promise.all([
    loadPools(),
    runInspect(PRESETS.inspect.pyusd.mint, PRESETS.inspect.pyusd.symbol),
    runGuardEvaluation("fixture"),
    loadDrill(),
    loadBlinkPreview(),
  ]);
}

bootstrap();
