import express from 'express';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const SUPPORTED_PERIODS = new Set(['3mo', '6mo', '1y', '2y', '5y']);
const PERIOD_TRADING_DAYS: Record<string, number> = {
  '3mo': 63,
  '6mo': 126,
  '1y': 252,
  '2y': 520,
  '5y': 1260,
};

const TICKER_NAMES: Record<string, string> = {
  '2330.TW': '台積電',
  '2317.TW': '鴻海',
  '0050.TW': '元大台灣50',
  '2454.TW': '聯發科',
  '2308.TW': '台達電',
  '2881.TW': '富邦金',
  '2882.TW': '國泰金',
  '2412.TW': '中華電',
  '0056.TW': '元大高股息',
  '00878.TW': '國泰永續高股息',
};

const ALLOWED_ARTIFACTS = [
  { id: 'stock_analytics', relPath: 'python_lab/stock_analytics.py', title: 'stock_analytics.py', language: 'python' },
  { id: 'test_stock_analytics', relPath: 'python_lab/test_stock_analytics.py', title: 'test_stock_analytics.py', language: 'python' },
  { id: 'notebook', relPath: 'python_lab/stock_analytics_lab.ipynb', title: 'stock_analytics_lab.ipynb', language: 'json' },
  { id: 'fixture_csv', relPath: 'python_lab/fixtures/tw_stocks_offline.csv', title: 'tw_stocks_offline.csv', language: 'csv' },
  { id: 'readme', relPath: 'README.md', title: 'README.md', language: 'markdown' },
];

type PricePoint = {
  date: string;
  close: number;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
};

function sanitizeTicker(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(val)) {
    throw new Error(`無效的股票代號格式: "${val}"`);
  }
  return val;
}

function validateAndSortPoints(points: PricePoint[], ticker: string): PricePoint[] {
  if (points.length === 0) {
    throw new Error(`${ticker}: 資料為空 (empty price series)`);
  }
  const seen = new Set<string>();
  const cleaned: PricePoint[] = [];

  for (const pt of points) {
    if (seen.has(pt.date)) {
      throw new Error(`${ticker}: 偵測到重複日期 ${pt.date}`);
    }
    seen.add(pt.date);
    if (!Number.isFinite(pt.close) || pt.close <= 0) {
      throw new Error(`${ticker}: ${pt.date} 偵測到無效或非正價格 ${pt.close}`);
    }
    cleaned.push(pt);
  }

  cleaned.sort((a, b) => a.date.localeCompare(b.date));
  return cleaned;
}

function toIsoDateFromEpochSeconds(sec: number, tzOffsetSec = 0): string {
  const d = new Date((sec + tzOffsetSec) * 1000);
  return d.toISOString().slice(0, 10);
}

const app = express();
app.use(express.json());

// Step 3: Live price endpoint (Yahoo Finance public chart API, adjclose == auto_adjust=True)
// NEVER silently falls back to fake/fixture data on error.
app.get('/api/prices', async (req, res) => {
  let ticker = '';
  const period = typeof req.query.period === 'string' ? req.query.period : '1y';

  try {
    ticker = sanitizeTicker(req.query.ticker);
    if (!SUPPORTED_PERIODS.has(period)) {
      res.status(400).json({
        error: `不支援的期間 "${period}"`,
        detail: '請選擇 3mo、6mo、1y、2y 或 5y。',
        ticker,
        period,
        isFixture: false,
      });
      return;
    }

    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${period}&interval=1d&events=div,splits`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 9000);

    let upstream: Response;
    try {
      upstream = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; StockAnalyticsLab/1.0)',
          Accept: 'application/json',
        },
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!upstream.ok) {
      res.status(502).json({
        error: `Yahoo Finance 回傳錯誤狀態 HTTP ${upstream.status}`,
        detail: `外部端點拒絕或無法取得 ${ticker} (${period})。本系統不會偷偷改用假資料，請稍後重試或手動切換為離線示範資料。`,
        ticker,
        period,
        isFixture: false,
      });
      return;
    }

    const payload = (await upstream.json()) as {
      chart?: {
        error?: { description?: string } | null;
        result?: Array<{
          meta?: {
            currency?: string;
            shortName?: string;
            longName?: string;
            gmtoffset?: number;
            symbol?: string;
          };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
            adjclose?: Array<{
              adjclose?: Array<number | null>;
            }>;
          };
        }> | null;
      };
    };

    const chartErr = payload?.chart?.error;
    if (chartErr) {
      res.status(404).json({
        error: `查無標的或端點錯誤: ${chartErr.description || 'Unknown error'}`,
        detail: `請確認代號 ${ticker}（例如台股上市加 .TW、上櫃加 .TWO）。`,
        ticker,
        period,
        isFixture: false,
      });
      return;
    }

    const result = payload?.chart?.result?.[0];
    const timestamps = result?.timestamp;
    const quote = result?.indicators?.quote?.[0];
    const adjList = result?.indicators?.adjclose?.[0]?.adjclose;
    const closeRawList = adjList && adjList.length > 0 ? adjList : quote?.close;
    const hasAdjClose = Boolean(adjList && adjList.length > 0);

    if (!result || !timestamps || timestamps.length === 0 || !closeRawList) {
      res.status(502).json({
        error: `${ticker}: 上游回傳空資料或缺少 Close/AdjClose 欄位`,
        detail: '未自動改用假資料。請確認代號與期間設定。',
        ticker,
        period,
        isFixture: false,
      });
      return;
    }

    const tzOffset = result.meta?.gmtoffset ?? 0;
    const byDate = new Map<string, PricePoint>();
    let droppedNullCount = 0;

    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i];
      const rawClose = closeRawList[i];
      if (rawClose === null || rawClose === undefined || !Number.isFinite(rawClose)) {
        droppedNullCount += 1;
        continue;
      }
      if (rawClose <= 0) {
        res.status(502).json({
          error: `${ticker}: 上游資料包含非正價格 (${rawClose})`,
          detail: '已阻擋無效報價，未自動替換假資料。',
          ticker,
          period,
          isFixture: false,
        });
        return;
      }

      const dateStr = toIsoDateFromEpochSeconds(ts, tzOffset);
      // Keep last record if intraday partial duplicate shares date with final bar
      byDate.set(dateStr, {
        date: dateStr,
        close: Number(rawClose.toFixed(4)),
        open: typeof quote?.open?.[i] === 'number' ? Number(quote.open[i]!.toFixed(4)) : null,
        high: typeof quote?.high?.[i] === 'number' ? Number(quote.high[i]!.toFixed(4)) : null,
        low: typeof quote?.low?.[i] === 'number' ? Number(quote.low[i]!.toFixed(4)) : null,
        volume: typeof quote?.volume?.[i] === 'number' ? Math.round(quote.volume[i]!) : null,
      });
    }

    const points = validateAndSortPoints([...byDate.values()], ticker);
    res.json({
      ticker,
      name: TICKER_NAMES[ticker] ?? result.meta?.shortName ?? result.meta?.longName ?? ticker,
      period,
      currency: result.meta?.currency ?? (ticker.endsWith('.TW') || ticker.endsWith('.TWO') ? 'TWD' : 'USD'),
      source: hasAdjClose
        ? 'Yahoo Finance Chart API (adjclose, 對應 auto_adjust=True)'
        : 'Yahoo Finance Chart API (close, 未含 adjclose)',
      isFixture: false,
      adjusted: hasAdjClose,
      droppedNullCount,
      points,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    res.status(isAbort ? 504 : 502).json({
      error: isAbort ? `連線 Yahoo Finance 逾時 (${ticker || 'unknown'})` : `外部資料擷取失敗: ${message}`,
      detail: '此錯誤代表即時網路擷取未成功，本系統不會靜默改用假資料。您可檢查網路或手動切換至「離線示範資料」。',
      ticker,
      period,
      isFixture: false,
    });
  }
});

// Explicitly labeled offline fixture endpoint
app.get('/api/fixture', (req, res) => {
  try {
    const ticker = sanitizeTicker(req.query.ticker || '2330.TW');
    const period = typeof req.query.period === 'string' && SUPPORTED_PERIODS.has(req.query.period)
      ? req.query.period
      : '1y';

    const csvPath = path.join(__dirname, 'python_lab', 'fixtures', 'tw_stocks_offline.csv');
    if (!fs.existsSync(csvPath)) {
      res.status(404).json({ error: '找不到離線 fixture CSV 檔案' });
      return;
    }

    const raw = fs.readFileSync(csvPath, 'utf-8');
    const lines = raw.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.startsWith('#'));
    if (lines.length < 2) {
      res.status(500).json({ error: '離線 fixture CSV 格式無效' });
      return;
    }

    const header = lines[0].split(',').map((h) => h.trim());
    const idxDate = header.indexOf('date');
    const idxTicker = header.indexOf('ticker');
    const idxOpen = header.indexOf('open');
    const idxHigh = header.indexOf('high');
    const idxLow = header.indexOf('low');
    const idxClose = header.indexOf('close');
    const idxVolume = header.indexOf('volume');

    const rows: PricePoint[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',');
      if ((cols[idxTicker] || '').trim().toUpperCase() !== ticker) continue;
      rows.push({
        date: (cols[idxDate] || '').trim(),
        close: Number(cols[idxClose]),
        open: idxOpen >= 0 && cols[idxOpen] ? Number(cols[idxOpen]) : null,
        high: idxHigh >= 0 && cols[idxHigh] ? Number(cols[idxHigh]) : null,
        low: idxLow >= 0 && cols[idxLow] ? Number(cols[idxLow]) : null,
        volume: idxVolume >= 0 && cols[idxVolume] ? Math.round(Number(cols[idxVolume])) : null,
      });
    }

    if (rows.length === 0) {
      res.status(404).json({
        error: `離線 fixture 未收錄 ${ticker}`,
        detail: '離線示範資料目前僅包含 2330.TW、2317.TW、0050.TW。若要查詢其他標的，請切換為「即時 Yahoo 資料」。',
      });
      return;
    }

    const validated = validateAndSortPoints(rows, ticker);
    const maxDays = PERIOD_TRADING_DAYS[period] ?? 252;
    const sliced = validated.slice(-maxDays);

    res.json({
      ticker,
      name: TICKER_NAMES[ticker] ?? ticker,
      period,
      currency: 'TWD',
      source: 'Offline Synthetic Fixture (示範用，非真實市場報價)',
      isFixture: true,
      adjusted: true,
      droppedNullCount: 0,
      points: sliced,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Serve lab artifacts (strict allowlist)
app.get('/api/artifacts', (_req, res) => {
  const items = ALLOWED_ARTIFACTS.map((entry) => {
    const absPath = path.join(__dirname, entry.relPath);
    if (!fs.existsSync(absPath)) {
      return null;
    }
    const content = fs.readFileSync(absPath, 'utf-8');
    return {
      id: entry.id,
      path: entry.relPath,
      title: entry.title,
      language: entry.language,
      sizeBytes: Buffer.byteLength(content, 'utf-8'),
      content,
    };
  }).filter(Boolean);

  res.json({ items });
});

// Real Python unittest execution endpoint (safe execFile, no shell interpolation)
app.post('/api/run-python-tests', (_req, res) => {
  const scriptPath = path.join(__dirname, 'python_lab', 'test_stock_analytics.py');
  const start = Date.now();

  execFile('python3', [scriptPath], { timeout: 10000, cwd: __dirname }, (err, stdout, stderr) => {
    const durationMs = Date.now() - start;
    const combined = `${stdout || ''}\n${stderr || ''}`;
    const parsedTests: { name: string; status: 'ok' | 'fail' | 'error' | 'skip' }[] = [];

    for (const line of combined.split(/\r?\n/)) {
      const m = line.match(/^(test_[a-zA-Z0-9_]+)\s+\([^)]+\)\s+\.\.\.\s+(ok|FAIL|ERROR|skipped.*)$/);
      if (m) {
        let status: 'ok' | 'fail' | 'error' | 'skip' = 'ok';
        if (m[2] === 'FAIL') status = 'fail';
        else if (m[2] === 'ERROR') status = 'error';
        else if (m[2].startsWith('skipped')) status = 'skip';
        parsedTests.push({ name: m[1], status });
      }
    }

    const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
    res.json({
      ok: exitCode === 0,
      exitCode,
      durationMs,
      command: 'python3 python_lab/test_stock_analytics.py',
      stdout: stdout || '',
      stderr: stderr || '',
      executedAt: new Date().toISOString(),
      parsedTests,
    });
  });
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Taiwan Stock Analytics Lab server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
