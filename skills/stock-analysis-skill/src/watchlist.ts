import ZAI from "z-ai-web-dev-sdk";
const STORAGE_KEY = "watchlist-data";
async function loadWatchlist() {
  try {
    const result = await window.storage?.get(STORAGE_KEY);
    if (result?.value) return JSON.parse(result.value);
  } catch {
  }
  return [];
}
async function saveWatchlist(items) {
  try {
    await window.storage?.set(STORAGE_KEY, JSON.stringify(items));
  } catch (err) {
    console.error("[watchlist] 保存失败:", err.message);
  }
}
async function fetchCurrentPrice(ticker) {
  try {
    const zai = await ZAI.create();
    const completion = await zai.chat.completions.create({
      messages: [{
        role: "user",
        content: `查询 ${ticker} 当前股价，只返回一个 JSON：{"price": 数字}，不要其他内容。`
      }],
      thinking: { type: "disabled" }
    });
    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw.replace(/```json|```/g, "").trim());
    return typeof parsed.price === "number" ? parsed.price : null;
  } catch {
    return null;
  }
}
function detectMarket(code) {
  if (/^\d{6}$/.test(code)) return "CN";
  if (/^\d{4,5}\.HK$/i.test(code)) return "HK";
  return "US";
}
export async function addToWatchlist(ticker, opts = {}) {
  ticker = ticker.toUpperCase();
  const currentPrice = await fetchCurrentPrice(ticker);
  if (currentPrice === null) {
    return { success: false, action: "error", message: `无法获取 ${ticker} 的价格，请确认代码正确` };
  }
  const watchlist = await loadWatchlist();
  const existingIdx = watchlist.findIndex((i) => i.ticker === ticker);
  if (existingIdx >= 0) {
    const existing = watchlist[existingIdx];
    if (opts.targetPrice !== void 0) existing.targetPrice = opts.targetPrice;
    if (opts.stopPrice !== void 0) existing.stopPrice = opts.stopPrice;
    if (opts.alertOnSignal !== void 0) existing.alertOnSignal = opts.alertOnSignal;
    if (opts.notes !== void 0) existing.notes = opts.notes;
    watchlist[existingIdx] = existing;
    await saveWatchlist(watchlist);
    return { success: true, action: "updated", message: `已更新 ${ticker} 的自选股设置`, item: existing };
  }
  const item = {
    ticker,
    market: detectMarket(ticker),
    addedAt: (/* @__PURE__ */ new Date()).toISOString(),
    priceAtAdd: currentPrice,
    targetPrice: opts.targetPrice ?? null,
    stopPrice: opts.stopPrice ?? null,
    alertOnSignal: opts.alertOnSignal ?? false,
    lastSignal: null,
    lastCheck: null,
    notes: opts.notes ?? null
  };
  watchlist.push(item);
  await saveWatchlist(watchlist);
  const alertDesc = [
    opts.targetPrice ? `目标价 $${opts.targetPrice}` : null,
    opts.stopPrice ? `止损价 $${opts.stopPrice}` : null,
    opts.alertOnSignal ? "信号变化提醒" : null
  ].filter(Boolean).join("，");
  return {
    success: true,
    action: "added",
    message: `已添加 ${ticker} 到自选股（当前价 $${currentPrice}${alertDesc ? `，设置了：${alertDesc}` : ""}）`,
    item
  };
}
export async function removeFromWatchlist(ticker) {
  ticker = ticker.toUpperCase();
  const watchlist = await loadWatchlist();
  const filtered = watchlist.filter((i) => i.ticker !== ticker);
  if (filtered.length === watchlist.length) {
    return { success: false, message: `${ticker} 不在自选股列表中` };
  }
  await saveWatchlist(filtered);
  return { success: true, message: `已从自选股中删除 ${ticker}` };
}
export async function listWatchlist() {
  const watchlist = await loadWatchlist();
  if (!watchlist.length) return { items: [], count: 0 };
  const items = await Promise.all(watchlist.map(async (item) => {
    const currentPrice = await fetchCurrentPrice(item.ticker);
    const changePct = currentPrice && item.priceAtAdd ? parseFloat(((currentPrice - item.priceAtAdd) / item.priceAtAdd * 100).toFixed(2)) : null;
    const toTargetPct = currentPrice && item.targetPrice ? parseFloat(((item.targetPrice - currentPrice) / currentPrice * 100).toFixed(2)) : null;
    const toStopPct = currentPrice && item.stopPrice ? parseFloat(((item.stopPrice - currentPrice) / currentPrice * 100).toFixed(2)) : null;
    return { ...item, currentPrice, changePct, toTargetPct, toStopPct };
  }));
  return { items, count: items.length };
}
export async function checkAlerts(currentSignals) {
  const watchlist = await loadWatchlist();
  const alerts = [];
  const now = (/* @__PURE__ */ new Date()).toISOString();
  for (const item of watchlist) {
    const currentPrice = await fetchCurrentPrice(item.ticker);
    if (currentPrice === null) continue;
    if (item.targetPrice && currentPrice >= item.targetPrice) {
      alerts.push({
        ticker: item.ticker,
        alertType: "target_hit",
        message: `🎯 ${item.ticker} 已触达目标价！当前 $${currentPrice.toFixed(2)} ≥ 目标 $${item.targetPrice}`,
        currentPrice,
        triggerValue: item.targetPrice,
        timestamp: now
      });
    }
    if (item.stopPrice && currentPrice <= item.stopPrice) {
      alerts.push({
        ticker: item.ticker,
        alertType: "stop_hit",
        message: `🛑 ${item.ticker} 已触达止损价！当前 $${currentPrice.toFixed(2)} ≤ 止损 $${item.stopPrice}`,
        currentPrice,
        triggerValue: item.stopPrice,
        timestamp: now
      });
    }
    if (item.alertOnSignal && currentSignals?.[item.ticker]) {
      const newSignal = currentSignals[item.ticker];
      if (item.lastSignal && newSignal !== item.lastSignal) {
        alerts.push({
          ticker: item.ticker,
          alertType: "signal_change",
          message: `📊 ${item.ticker} 信号变化：${item.lastSignal} → ${newSignal}`,
          currentPrice,
          triggerValue: `${item.lastSignal} → ${newSignal}`,
          timestamp: now
        });
      }
      item.lastSignal = newSignal;
    }
    item.lastCheck = now;
  }
  await saveWatchlist(watchlist);
  return { alerts, count: alerts.length };
}
export function formatWatchlistMarkdown(data) {
  if (data.count === 0) {
    return `## 📋 自选股列表

_自选股为空。使用 \`/stock_watch AAPL\` 添加股票。_
`;
  }
  let md = `## 📋 自选股列表（共 ${data.count} 只）

`;
  md += `| 代码 | 当前价 | 较买入 | 目标价 | 止损价 | 距目标 | 最新信号 |
`;
  md += `|------|--------|--------|--------|--------|--------|----------|
`;
  for (const item of data.items) {
    const price = item.currentPrice ? `$${item.currentPrice.toFixed(2)}` : "暂缺";
    const change = item.changePct !== null ? `${item.changePct > 0 ? "🟢+" : "🔴"}${item.changePct.toFixed(2)}%` : "—";
    const target = item.targetPrice ? `$${item.targetPrice}` : "—";
    const stop = item.stopPrice ? `$${item.stopPrice}` : "—";
    const toTarget = item.toTargetPct !== null ? `${item.toTargetPct > 0 ? "+" : ""}${item.toTargetPct.toFixed(1)}%` : "—";
    const signal = item.lastSignal ?? "—";
    md += `| ${item.ticker} | ${price} | ${change} | ${target} | ${stop} | ${toTarget} | ${signal} |
`;
  }
  const triggered = data.items.filter(
    (i) => i.targetPrice && i.currentPrice && i.currentPrice >= i.targetPrice || i.stopPrice && i.currentPrice && i.currentPrice <= i.stopPrice
  );
  if (triggered.length > 0) {
    md += `
### ⚡ 已触发提醒
`;
    for (const item of triggered) {
      if (item.targetPrice && item.currentPrice && item.currentPrice >= item.targetPrice) {
        md += `- 🎯 **${item.ticker}** 已达目标价 $${item.targetPrice}
`;
      }
      if (item.stopPrice && item.currentPrice && item.currentPrice <= item.stopPrice) {
        md += `- 🛑 **${item.ticker}** 已触止损 $${item.stopPrice}
`;
      }
    }
  }
  return md;
}
export function formatAlertsMarkdown(result) {
  if (result.count === 0) {
    return `## 🔔 自选股提醒检查

_当前没有触发任何提醒。_
`;
  }
  let md = `## 🔔 自选股提醒（${result.count} 条触发）

`;
  for (const alert of result.alerts) {
    md += `- ${alert.message}
`;
  }
  return md;
}
