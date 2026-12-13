import ZAI from "z-ai-web-dev-sdk";
import { fetchMultipleStocks, fetchMarketOverview, fetchGlobalMacro } from "./dataFetcher";
import { analyzeMultipleStocks, analyzeChartImage } from "./analyzer";
import { analyzeDividends, formatDividendMarkdown } from "./dividend";
import { scanRumors, formatRumorMarkdown } from "./rumorScanner";
import {
  addToWatchlist,
  removeFromWatchlist,
  listWatchlist,
  checkAlerts,
  formatWatchlistMarkdown,
  formatAlertsMarkdown
} from "./watchlist";
function parseInput(raw) {
  const stocks = [];
  const positions = {};
  let outputFormat = "markdown";
  let mode = "full";
  let includeMarketReview = false;
  let includeGlobalMacro = true;
  let includeDividend = false;
  if (typeof raw === "string") {
    raw.split(/[,，\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean).forEach((c) => stocks.push(c));
  } else if (typeof raw === "object" && raw !== null) {
    const input = raw;
    const rawStocks = input.stocks ?? (input.stock ? [input.stock] : []);
    for (const s of rawStocks) {
      if (typeof s === "string") stocks.push(s.trim().toUpperCase());
      else if (s.code) {
        const code = s.code.trim().toUpperCase();
        stocks.push(code);
        if (s.position) positions[code] = s.position;
      }
    }
    outputFormat = input.outputFormat ?? input.format ?? "markdown";
    mode = input.mode ?? "full";
    includeMarketReview = input.includeMarketReview ?? false;
    includeGlobalMacro = input.includeGlobalMacro ?? true;
    includeDividend = input.includeDividend ?? false;
  }
  return { stocks, positions, outputFormat, mode, includeMarketReview, includeGlobalMacro, includeDividend };
}
function log(msg) {
  console.log(`[${(/* @__PURE__ */ new Date()).toISOString()}] ${msg}`);
}
function buildFullReport(results, globalMacro, marketOverview) {
  const date = (/* @__PURE__ */ new Date()).toLocaleDateString("zh-CN");
  const buy = results.filter((r) => ["买入", "强烈买入"].includes(r.verdict)).length;
  const watch = results.filter((r) => r.verdict === "观望").length;
  const sell = results.filter((r) => r.verdict === "卖出").length;
  let output = `# 📈 股票智能分析报告
**生成时间：** ${date}　｜　**分析 ${results.length} 只**　｜　🟢买入/强烈买入 ${buy}　🟡观望 ${watch}　🔴卖出 ${sell}

`;
  if (globalMacro) output += `---

## 🌍 全球宏观速览

${globalMacro}

`;
  if (marketOverview) output += `---

## 🎯 大盘复盘

${marketOverview}

`;
  output += `---

## 📊 个股决策仪表盘

`;
  output += results.map((r) => {
    const warn = r.warnings.length > 0 ? `
> ⚠️ **预警：** ${r.warnings.join(" | ")}
` : "";
    return `${warn}
${r.analysis}

---
`;
  }).join("\n");
  return output;
}
async function exportToFormat(content, format) {
  const zai = await ZAI.create();
  const isPDF = format === "pdf";
  const completion = await zai.chat.completions.create({
    messages: [{
      role: "user",
      content: isPDF ? `请创建一份 PDF 文档，内容是以下股票研报。要求：A4页面，中文字体，每只股票独立分页，结论用颜色标注，末尾附免责声明。

${content}` : `请创建一份 Word (.docx) 文档，内容是以下股票研报。要求：保留标题层级，每只股票独立分页，作战计划用表格，末尾附免责声明。

${content}`
    }],
    thinking: { type: "disabled" }
  });
  return completion.choices[0]?.message?.content ?? `${isPDF ? "PDF" : "Word"} 生成完成`;
}
export async function run(rawInput) {
  let parsed;
  try {
    parsed = parseInput(rawInput);
  } catch (err) {
    return {
      success: false,
      format: "markdown",
      content: `❌ 输入解析失败：${err.message}`,
      summary: { total: 0, buy: 0, watch: 0, sell: 0, errors: 0 },
      error: err.message
    };
  }
  const { stocks, positions, outputFormat, mode, includeMarketReview, includeGlobalMacro, includeDividend } = parsed;
  if (!stocks.length) return {
    success: false,
    format: outputFormat,
    content: "❌ 未提供股票代码",
    summary: { total: 0, buy: 0, watch: 0, sell: 0, errors: 0 }
  };
  log(`分析 ${stocks.length} 只：${stocks.join(", ")} | 格式：${outputFormat}`);
  let globalMacro;
  let marketOverview;
  await Promise.all([
    includeGlobalMacro ? fetchGlobalMacro().then((r) => {
      globalMacro = r;
    }) : Promise.resolve(),
    includeMarketReview ? fetchMarketOverview().then((r) => {
      marketOverview = r;
    }) : Promise.resolve()
  ]);
  let stockDataList;
  try {
    stockDataList = await fetchMultipleStocks(stocks, mode);
    log(`数据完成：${stockDataList.filter((d) => !d.error).length}/${stocks.length}`);
  } catch (err) {
    return {
      success: false,
      format: outputFormat,
      content: `❌ 数据抓取失败：${err.message}`,
      summary: { total: stocks.length, buy: 0, watch: 0, sell: 0, errors: stocks.length },
      error: err.message
    };
  }
  const analysisResults = await analyzeMultipleStocks(stockDataList, outputFormat, positions, includeDividend);
  const signals = {};
  for (const r of analysisResults) signals[r.code] = r.verdict;
  await checkAlerts(signals).catch(() => {
  });
  let content;
  try {
    const markdown = buildFullReport(analysisResults, globalMacro, marketOverview);
    if (outputFormat === "pdf") content = await exportToFormat(markdown, "pdf");
    else if (outputFormat === "word") content = await exportToFormat(markdown, "word");
    else content = markdown;
  } catch (err) {
    return {
      success: false,
      format: outputFormat,
      content: `❌ 报告生成失败：${err.message}`,
      summary: { total: stocks.length, buy: 0, watch: 0, sell: 0, errors: stocks.length },
      error: err.message
    };
  }
  const summary = {
    total: analysisResults.length,
    buy: analysisResults.filter((r) => ["买入", "强烈买入"].includes(r.verdict)).length,
    watch: analysisResults.filter((r) => r.verdict === "观望").length,
    sell: analysisResults.filter((r) => r.verdict === "卖出").length,
    errors: stockDataList.filter((d) => d.error).length
  };
  log(`完成 ✅ 买入:${summary.buy} 观望:${summary.watch} 卖出:${summary.sell}`);
  return { success: true, format: outputFormat, content, summary };
}
export async function runDividend(tickers) {
  const codes = Array.isArray(tickers) ? tickers : tickers.split(/[,，\s]+/).filter(Boolean);
  log(`股息分析：${codes.join(", ")}`);
  const results = await analyzeDividends(codes.map((c) => c.toUpperCase()));
  let output = `# 💰 股息分析报告
**生成时间：** ${(/* @__PURE__ */ new Date()).toLocaleDateString("zh-CN")}

---

`;
  for (const r of results) output += formatDividendMarkdown(r) + "\n\n---\n\n";
  output += "_以上数据仅供参考，不构成投资建议。_";
  return output;
}
export async function runRumorScan() {
  log("开始传闻扫描...");
  const result = await scanRumors();
  return formatRumorMarkdown(result);
}
export async function runWatchlistAdd(ticker, opts = {}) {
  const result = await addToWatchlist(ticker, opts);
  return result.message;
}
export async function runWatchlistRemove(ticker) {
  const result = await removeFromWatchlist(ticker);
  return result.message;
}
export async function runWatchlistList() {
  const data = await listWatchlist();
  return formatWatchlistMarkdown(data);
}
export async function runWatchlistCheck() {
  const result = await checkAlerts();
  return formatAlertsMarkdown(result);
}
export async function runChartAnalysis(stockCode, imageUrlOrBase64, isBase64 = false) {
  try {
    const result = await analyzeChartImage(imageUrlOrBase64, stockCode, isBase64);
    return { success: true, content: result };
  } catch (err) {
    return { success: false, content: `K线图分析失败：${err.message}` };
  }
}
async function cli() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === "--help") {
    console.log(`
Stock Analysis Skill CLI

命令：
  analyze <代码,...> [markdown|pdf|word] [--market-review] [--dividend]
  dividend <代码,...>
  rumors
  watch add <代码> [--target 价格] [--stop 价格] [--signal]
  watch remove <代码>
  watch list
  watch check

示例：
  ts-node src/index.ts analyze 600519,00700.HK,AAPL
  ts-node src/index.ts analyze AAPL --dividend
  ts-node src/index.ts dividend JNJ PG KO
  ts-node src/index.ts rumors
  ts-node src/index.ts watch add AAPL --target 200 --stop 150
  ts-node src/index.ts watch list
    `);
    process.exit(0);
  }
  if (cmd === "analyze") {
    const codes = (args[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const format = ["markdown", "pdf", "word"].find((f) => args.includes(f)) ?? "markdown";
    const includeMarketReview = args.includes("--market-review");
    const includeDividend = args.includes("--dividend");
    const result = await run({ stocks: codes, outputFormat: format, includeMarketReview, includeDividend });
    console.log(result.content);
    console.log("\n📊 汇总:", result.summary);
  } else if (cmd === "dividend") {
    const codes = args.slice(1).filter((a) => !a.startsWith("--"));
    console.log(await runDividend(codes));
  } else if (cmd === "rumors") {
    console.log(await runRumorScan());
  } else if (cmd === "watch") {
    const sub = args[1];
    if (sub === "add") {
      const ticker = args[2];
      const targetIdx = args.indexOf("--target");
      const stopIdx = args.indexOf("--stop");
      console.log(await runWatchlistAdd(ticker, {
        targetPrice: targetIdx >= 0 ? Number(args[targetIdx + 1]) : void 0,
        stopPrice: stopIdx >= 0 ? Number(args[stopIdx + 1]) : void 0,
        alertOnSignal: args.includes("--signal")
      }));
    } else if (sub === "remove") {
      console.log(await runWatchlistRemove(args[2]));
    } else if (sub === "list") {
      console.log(await runWatchlistList());
    } else if (sub === "check") {
      console.log(await runWatchlistCheck());
    }
  }
}
if (require.main === module) {
  cli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
