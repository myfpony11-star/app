import type {
  PricePoint,
  SummaryRow,
  TestCaseResult,
  TickerSeries,
} from './types.ts';
import { DEFAULT_TICKER_META, EXTRA_COLORS } from './types.ts';

export const TRADING_DAYS_PER_YEAR = 252;

export class PriceDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PriceDataError';
  }
}

export function getTickerColor(ticker: string, fallbackIndex = 0): string {
  return DEFAULT_TICKER_META[ticker]?.color ?? EXTRA_COLORS[fallbackIndex % EXTRA_COLORS.length];
}

export function getTickerDisplayName(ticker: string, fallbackName?: string): string {
  return DEFAULT_TICKER_META[ticker]?.name ?? fallbackName ?? ticker;
}

/**
 * Validate raw daily price rows:
 * - Non-empty
 * - Valid date string
 * - Finite numeric Close > 0
 * - No duplicate dates
 * - Chronological ascending order (sorted if allowSort=true)
 */
export function validatePricePoints(
  rows: PricePoint[],
  ticker: string,
  allowSort = true
): PricePoint[] {
  if (!rows || rows.length === 0) {
    throw new PriceDataError(`${ticker}: 資料為空 (empty price series)`);
  }

  const seenDates = new Set<string>();
  const cleaned: PricePoint[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row.date || typeof row.date !== 'string') {
      throw new PriceDataError(`${ticker}: 第 ${i} 筆缺少有效日期`);
    }
    if (seenDates.has(row.date)) {
      throw new PriceDataError(`${ticker}: 偵測到重複日期 ${row.date}`);
    }
    seenDates.add(row.date);

    const close = Number(row.close);
    if (row.close === null || row.close === undefined || !Number.isFinite(close)) {
      throw new PriceDataError(`${ticker}: ${row.date} Close 缺少數值或為 NaN/Inf`);
    }
    if (close <= 0) {
      throw new PriceDataError(`${ticker}: ${row.date} 偵測到非正價格 ${close}`);
    }

    cleaned.push({ ...row, close });
  }

  const isSorted = cleaned.every((p, idx) => idx === 0 || cleaned[idx - 1].date < p.date);
  if (!isSorted) {
    if (!allowSort) {
      throw new PriceDataError(`${ticker}: 日期未依遞增順序排列`);
    }
    cleaned.sort((a, b) => a.date.localeCompare(b.date));
  }

  return cleaned;
}

/**
 * Formula: r_t = (P_t / P_{t-1}) - 1
 */
export function computeDailyReturns(prices: number[]): (number | null)[] {
  if (prices.length === 0) return [];
  const result: (number | null)[] = [null];
  for (let i = 1; i < prices.length; i++) {
    const prev = prices[i - 1];
    const curr = prices[i];
    if (!Number.isFinite(prev) || !Number.isFinite(curr) || prev <= 0 || curr <= 0) {
      throw new PriceDataError(`無效價格於索引 ${i}: prev=${prev}, curr=${curr}`);
    }
    result.push(curr / prev - 1);
  }
  return result;
}

/**
 * Formula: N_t = (P_t / P_0) * 100
 */
export function computeNormalizedBase100(prices: number[]): number[] {
  if (prices.length === 0) {
    throw new PriceDataError('不可對空序列進行標準化');
  }
  const base = prices[0];
  if (!Number.isFinite(base) || base <= 0) {
    throw new PriceDataError(`首日價格必須為正有限數值，收到 ${base}`);
  }
  return prices.map((p, idx) => {
    if (!Number.isFinite(p) || p <= 0) {
      throw new PriceDataError(`第 ${idx} 筆價格無效: ${p}`);
    }
    return (p / base) * 100;
  });
}

/**
 * Formula: SMA_w(t) = (1/w) * sum_{k=0}^{w-1} P_{t-k}
 */
export function computeSMA(prices: number[], window: number): (number | null)[] {
  if (window <= 0 || !Number.isInteger(window)) {
    throw new PriceDataError('window 必須為正整數');
  }
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < prices.length; i++) {
    const val = prices[i];
    if (!Number.isFinite(val) || val <= 0) {
      throw new PriceDataError(`第 ${i} 筆價格無效: ${val}`);
    }
    sum += val;
    if (i >= window) {
      sum -= prices[i - window];
    }
    out.push(i >= window - 1 ? sum / window : null);
  }
  return out;
}

/**
 * Formula: sigma_ann = std_sample(r_t, ddof=1) * sqrt(252)
 */
export function computeAnnualizedVolatility(
  prices: number[],
  tradingDays = TRADING_DAYS_PER_YEAR
): number | null {
  const rets = computeDailyReturns(prices).filter((v): v is number => v !== null);
  if (rets.length < 2) return null;
  const mean = rets.reduce((acc, v) => acc + v, 0) / rets.length;
  const variance = rets.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(tradingDays);
}

/**
 * Formula: DD_t = (P_t / cummax(P)_t) - 1
 */
export function computeDrawdownSeries(prices: number[]): number[] {
  if (prices.length === 0) {
    throw new PriceDataError('不可對空序列計算回撤');
  }
  let peak = -Infinity;
  return prices.map((p, idx) => {
    if (!Number.isFinite(p) || p <= 0) {
      throw new PriceDataError(`第 ${idx} 筆價格無效: ${p}`);
    }
    if (p > peak) peak = p;
    return p / peak - 1;
  });
}

/**
 * Formula: MDD = min_t(DD_t)
 */
export function computeMaxDrawdownWithDates(
  prices: number[],
  dates: string[]
): { maxDrawdown: number; peakDate: string; troughDate: string } {
  if (prices.length === 0 || prices.length !== dates.length) {
    throw new PriceDataError('價格與日期長度不一致或為空');
  }
  let peakVal = -Infinity;
  let peakIdx = 0;
  let maxDd = 0;
  let bestPeakIdx = 0;
  let bestTroughIdx = 0;

  for (let i = 0; i < prices.length; i++) {
    if (prices[i] > peakVal) {
      peakVal = prices[i];
      peakIdx = i;
    }
    const dd = prices[i] / peakVal - 1;
    if (dd < maxDd) {
      maxDd = dd;
      bestPeakIdx = peakIdx;
      bestTroughIdx = i;
    }
  }
  return {
    maxDrawdown: maxDd,
    peakDate: dates[bestPeakIdx],
    troughDate: dates[bestTroughIdx],
  };
}

/**
 * Inner join across all ticker series on ISO trading date string.
 */
export function alignCommonDates(seriesList: TickerSeries[]): {
  dates: string[];
  alignedByTicker: Record<string, number[]>;
  pointsByTicker: Record<string, PricePoint[]>;
} {
  if (seriesList.length === 0) {
    throw new PriceDataError('至少需要一檔標的進行日期對齊');
  }

  let commonSet = new Set(seriesList[0].points.map((p) => p.date));
  for (let i = 1; i < seriesList.length; i++) {
    const nextSet = new Set(seriesList[i].points.map((p) => p.date));
    commonSet = new Set([...commonSet].filter((d) => nextSet.has(d)));
  }

  const dates = [...commonSet].sort((a, b) => a.localeCompare(b));
  if (dates.length === 0) {
    throw new PriceDataError('所選標的之間沒有共同交易日期可對齊');
  }

  const alignedByTicker: Record<string, number[]> = {};
  const pointsByTicker: Record<string, PricePoint[]> = {};

  for (const s of seriesList) {
    const lookup = new Map(s.points.map((p) => [p.date, p]));
    const pts = dates.map((d) => lookup.get(d)!);
    pointsByTicker[s.ticker] = pts;
    alignedByTicker[s.ticker] = pts.map((p) => p.close);
  }

  return { dates, alignedByTicker, pointsByTicker };
}

export function buildSummaryTable(
  seriesList: TickerSeries[],
  dates: string[],
  alignedByTicker: Record<string, number[]>
): SummaryRow[] {
  return seriesList.map((s, idx) => {
    const closes = alignedByTicker[s.ticker];
    const sma20 = computeSMA(closes, 20);
    const sma50 = computeSMA(closes, 50);
    const norm = computeNormalizedBase100(closes);
    const vol = computeAnnualizedVolatility(closes);
    const ddInfo = computeMaxDrawdownWithDates(closes, dates);
    const latest20 = sma20[sma20.length - 1];
    const latest50 = sma50[sma50.length - 1];
    const lastClose = closes[closes.length - 1];

    let smaSignalLabel = '資料不足 (<50日)';
    if (latest20 !== null && latest50 !== null) {
      if (lastClose >= latest20 && latest20 >= latest50) {
        smaSignalLabel = '均線之上 (SMA20≥50)';
      } else if (lastClose < latest20 && latest20 < latest50) {
        smaSignalLabel = '均線之下 (SMA20<50)';
      } else if (lastClose >= latest20 && latest20 < latest50) {
        smaSignalLabel = '位於 SMA20 上 / 50 下';
      } else {
        smaSignalLabel = '位於 SMA20 下 / 50 上';
      }
    } else if (latest20 !== null) {
      smaSignalLabel = lastClose >= latest20 ? '位於 SMA20 之上' : '位於 SMA20 之下';
    }

    return {
      ticker: s.ticker,
      name: getTickerDisplayName(s.ticker, s.name),
      color: getTickerColor(s.ticker, idx),
      currency: s.currency,
      source: s.source,
      isFixture: s.isFixture,
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      observations: dates.length,
      startClose: closes[0],
      endClose: lastClose,
      totalReturn: lastClose / closes[0] - 1,
      endNormalized100: norm[norm.length - 1],
      annualizedVolatility: vol,
      maxDrawdown: ddInfo.maxDrawdown,
      maxDrawdownPeakDate: ddInfo.peakDate,
      maxDrawdownTroughDate: ddInfo.troughDate,
      latestSma20: latest20,
      latestSma50: latest50,
      smaSignalLabel,
    };
  });
}

/**
 * Built-in synthetic series [100, 110, 99, 108] required by Step 6.
 */
export function buildSyntheticLabSeries(): TickerSeries {
  return {
    ticker: 'SYNTH.LAB',
    name: '合成驗證序列',
    period: '3mo',
    currency: 'PTS',
    source: 'Synthetic Verification Input [100, 110, 99, 108]',
    isFixture: true,
    adjusted: true,
    points: [
      { date: '2026-01-02', close: 100 },
      { date: '2026-01-03', close: 110 },
      { date: '2026-01-06', close: 99 },
      { date: '2026-01-07', close: 108 },
    ],
  };
}

/**
 * Executes the client-side TypeScript parity test suite (mirrors Python unittest).
 */
export function runTypeScriptAnalyticsTests(): TestCaseResult[] {
  const cases: { id: string; name: string; description: string; fn: () => { expected: string; actual: string; passed: boolean } }[] = [
    {
      id: 'ts-synth-norm-mdd',
      name: '合成價格 [100, 110, 99, 108] 標準化與 MDD',
      description: '驗證共同起點 100 序列與最大回撤恰好為 -10.00%',
      fn: () => {
        const prices = [100, 110, 99, 108];
        const norm = computeNormalizedBase100(prices).map((v) => Number(v.toFixed(4)));
        const dd = computeDrawdownSeries(prices);
        const mdd = Math.min(...dd);
        const passed =
          norm.join(',') === '100,110,99,108' && Math.abs(mdd - -0.1) < 1e-9;
        return {
          expected: 'norm=[100,110,99,108], MDD=-10.00%',
          actual: `norm=[${norm.join(',')}], MDD=${(mdd * 100).toFixed(2)}%`,
          passed,
        };
      },
    },
    {
      id: 'ts-daily-returns',
      name: '日報酬 pct_change 驗證',
      description: '首日為 null，後續為 (P_t / P_{t-1}) - 1',
      fn: () => {
        const rets = computeDailyReturns([100, 110, 99, 108]);
        const passed =
          rets[0] === null &&
          Math.abs((rets[1] ?? 0) - 0.1) < 1e-9 &&
          Math.abs((rets[2] ?? 0) - -0.1) < 1e-9 &&
          Math.abs((rets[3] ?? 0) - (108 / 99 - 1)) < 1e-9;
        return {
          expected: '[null, +10.00%, -10.00%, +9.09%]',
          actual: `[${rets.map((r) => (r === null ? 'null' : `${(r * 100 >= 0 ? '+' : '')}${(r * 100).toFixed(2)}%`)).join(', ')}]`,
          passed,
        };
      },
    },
    {
      id: 'ts-empty-data',
      name: '空資料錯誤攔截',
      description: '空陣列必須拋出 PriceDataError',
      fn: () => {
        let threw = false;
        try {
          validatePricePoints([], '2330.TW');
        } catch (err) {
          threw = err instanceof PriceDataError;
        }
        return {
          expected: '拋出 PriceDataError',
          actual: threw ? '已攔截 PriceDataError' : '未攔截',
          passed: threw,
        };
      },
    },
    {
      id: 'ts-short-series',
      name: '短序列 SMA 與波動率安全處理',
      description: '2 筆價格不應崩潰，SMA20/50 與年化波動率回傳 null',
      fn: () => {
        const s20 = computeSMA([100, 102], 20);
        const s50 = computeSMA([100, 102], 50);
        const vol = computeAnnualizedVolatility([100, 102]);
        const passed = s20.every((x) => x === null) && s50.every((x) => x === null) && vol === null;
        return {
          expected: 'SMA20=null, SMA50=null, vol=null',
          actual: `SMA20=[${s20.map(String).join(',')}], vol=${String(vol)}`,
          passed,
        };
      },
    },
    {
      id: 'ts-nan-rejected',
      name: '缺值與 NaN 價格拒絕',
      description: 'Close 為 NaN 時必須拋出 PriceDataError',
      fn: () => {
        let threw = false;
        try {
          validatePricePoints([{ date: '2026-01-02', close: Number.NaN }], '2330.TW');
        } catch (err) {
          threw = err instanceof PriceDataError;
        }
        return {
          expected: '拋出 PriceDataError',
          actual: threw ? '已攔截 NaN' : '未攔截',
          passed: threw,
        };
      },
    },
    {
      id: 'ts-non-positive',
      name: '非正價格 (0 / 負數) 拒絕',
      description: 'Close <= 0 必須拋出 PriceDataError',
      fn: () => {
        let threwZero = false;
        let threwNeg = false;
        try {
          validatePricePoints([{ date: '2026-01-02', close: 0 }], '2330.TW');
        } catch {
          threwZero = true;
        }
        try {
          validatePricePoints([{ date: '2026-01-02', close: -5 }], '2330.TW');
        } catch {
          threwNeg = true;
        }
        const passed = threwZero && threwNeg;
        return {
          expected: '0 與 -5 皆拋出錯誤',
          actual: `0:${threwZero ? '已攔截' : '未攔截'}, -5:${threwNeg ? '已攔截' : '未攔截'}`,
          passed,
        };
      },
    },
    {
      id: 'ts-duplicate-dates',
      name: '重複交易日期拒絕',
      description: '相同日期出現兩次必須拋出 PriceDataError',
      fn: () => {
        let threw = false;
        try {
          validatePricePoints(
            [
              { date: '2026-01-02', close: 100 },
              { date: '2026-01-02', close: 101 },
            ],
            '2330.TW'
          );
        } catch {
          threw = true;
        }
        return {
          expected: '拋出重複日期錯誤',
          actual: threw ? '已攔截重複日期' : '未攔截',
          passed: threw,
        };
      },
    },
    {
      id: 'ts-common-alignment',
      name: '多資產共同日期對齊 (Inner Join)',
      description: '僅保留兩檔標的同時存在的交易日',
      fn: () => {
        const s1: TickerSeries = {
          ticker: '2330.TW',
          name: '台積電',
          period: '3mo',
          currency: 'TWD',
          source: 'test',
          isFixture: true,
          adjusted: true,
          points: [
            { date: '2026-01-02', close: 100 },
            { date: '2026-01-03', close: 110 },
            { date: '2026-01-06', close: 105 },
          ],
        };
        const s2: TickerSeries = {
          ticker: '0050.TW',
          name: '元大台灣50',
          period: '3mo',
          currency: 'TWD',
          source: 'test',
          isFixture: true,
          adjusted: true,
          points: [
            { date: '2026-01-03', close: 50 },
            { date: '2026-01-06', close: 52 },
            { date: '2026-01-07', close: 51 },
          ],
        };
        const { dates, alignedByTicker } = alignCommonDates([s1, s2]);
        const passed =
          dates.join(',') === '2026-01-03,2026-01-06' &&
          alignedByTicker['2330.TW'].join(',') === '110,105' &&
          alignedByTicker['0050.TW'].join(',') === '50,52';
        return {
          expected: '2026-01-03, 2026-01-06',
          actual: dates.join(', '),
          passed,
        };
      },
    },
  ];

  return cases.map((c) => {
    const t0 = performance.now();
    const res = c.fn();
    return {
      id: c.id,
      name: c.name,
      description: c.description,
      passed: res.passed,
      expected: res.expected,
      actual: res.actual,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    };
  });
}
