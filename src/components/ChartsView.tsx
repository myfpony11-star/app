import { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeDrawdownSeries,
  computeNormalizedBase100,
  computeSMA,
  getTickerColor,
  getTickerDisplayName,
} from '../lib/analytics.ts';
import type { DataMode, SummaryRow, TickerSeries } from '../lib/types.ts';
import { formatIndex, formatPercent, formatPrice, formatShortDate } from './Formatters.ts';

interface ChartsViewProps {
  seriesList: TickerSeries[];
  dates: string[];
  alignedByTicker: Record<string, number[]>;
  summaryRows: SummaryRow[];
  focusTicker: string;
  onFocusTickerChange: (ticker: string) => void;
  dataMode: DataMode;
}

export function ChartsView({
  seriesList,
  dates,
  alignedByTicker,
  summaryRows,
  focusTicker,
  onFocusTickerChange,
  dataMode,
}: ChartsViewProps) {
  const effectiveFocus = alignedByTicker[focusTicker]
    ? focusTicker
    : seriesList[0]?.ticker ?? '';
  const focusSeries = seriesList.find((s) => s.ticker === effectiveFocus);
  const focusSummary = summaryRows.find((r) => r.ticker === effectiveFocus);
  const currency = focusSeries?.currency ?? 'TWD';

  const modeCaption =
    dataMode === 'live'
      ? '即時 Yahoo Finance 資料 (adjclose / auto_adjust=True)'
      : dataMode === 'synthetic'
        ? '合成驗證序列 [100, 110, 99, 108]'
        : '離線示範資料 (Offline Fixture，非真實報價)';

  const priceChartData = useMemo(() => {
    const closes = alignedByTicker[effectiveFocus] ?? [];
    if (closes.length === 0) return [];
    const sma20 = computeSMA(closes, 20);
    const sma50 = computeSMA(closes, 50);
    return dates.map((date, idx) => ({
      date,
      close: Number(closes[idx].toFixed(2)),
      sma20: sma20[idx] !== null ? Number(sma20[idx]!.toFixed(2)) : null,
      sma50: sma50[idx] !== null ? Number(sma50[idx]!.toFixed(2)) : null,
    }));
  }, [alignedByTicker, effectiveFocus, dates]);

  const normalizedChartData = useMemo(() => {
    const normMap: Record<string, number[]> = {};
    for (const s of seriesList) {
      normMap[s.ticker] = computeNormalizedBase100(alignedByTicker[s.ticker] ?? []);
    }
    return dates.map((date, idx) => {
      const row: Record<string, string | number> = { date };
      for (const s of seriesList) {
        row[s.ticker] = Number(normMap[s.ticker][idx].toFixed(2));
      }
      return row;
    });
  }, [seriesList, alignedByTicker, dates]);

  const drawdownChartData = useMemo(() => {
    const ddMap: Record<string, number[]> = {};
    for (const s of seriesList) {
      ddMap[s.ticker] = computeDrawdownSeries(alignedByTicker[s.ticker] ?? []);
    }
    return dates.map((date, idx) => {
      const row: Record<string, string | number> = { date };
      for (const s of seriesList) {
        row[s.ticker] = Number((ddMap[s.ticker][idx] * 100).toFixed(2));
      }
      return row;
    });
  }, [seriesList, alignedByTicker, dates]);

  const bestRow = useMemo(
    () =>
      summaryRows.reduce<SummaryRow | null>(
        (best, r) => (!best || r.totalReturn > best.totalReturn ? r : best),
        null
      ),
    [summaryRows]
  );

  const worstDdRow = useMemo(
    () =>
      summaryRows.reduce<SummaryRow | null>(
        (worst, r) => (!worst || r.maxDrawdown < worst.maxDrawdown ? r : worst),
        null
      ),
    [summaryRows]
  );

  const highestVolRow = useMemo(
    () =>
      summaryRows.reduce<SummaryRow | null>((highest, r) => {
        if (r.annualizedVolatility === null) return highest;
        if (!highest || highest.annualizedVolatility === null) return r;
        return r.annualizedVolatility > highest.annualizedVolatility ? r : highest;
      }, null),
    [summaryRows]
  );

  const showDots = dates.length <= 20;

  return (
    <div className="space-y-6">
      {/* 4-column Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">共同對齊區間</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {dates.length} 個交易日
          </p>
          <p className="mt-1 font-mono tabular-nums text-xs text-slate-500">
            {dates[0]} — {dates[dates.length - 1]}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">期間最高報酬</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {bestRow ? formatPercent(bestRow.totalReturn, true) : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {bestRow ? `${bestRow.ticker} ${bestRow.name}` : '—'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">最高年化波動率</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {highestVolRow ? formatPercent(highestVolRow.annualizedVolatility) : '資料不足'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {highestVolRow ? `${highestVolRow.ticker} · std × √252` : '需至少 3 筆價格'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">最深歷史回撤 (MDD)</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-red-700">
            {worstDdRow ? formatPercent(worstDdRow.maxDrawdown) : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {worstDdRow ? `${worstDdRow.ticker} · ${worstDdRow.maxDrawdownTroughDate}` : '—'}
          </p>
        </div>
      </section>

      {/* Chart 1: Adjusted Price + SMA20 / SMA50 */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              1. 調整後收盤價與移動平均線（SMA20 / SMA50）
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {effectiveFocus} {getTickerDisplayName(effectiveFocus, focusSeries?.name)}
              <span className="mx-1.5" aria-hidden="true">·</span>
              幣別 {currency}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {modeCaption}
            </p>
          </div>
          {seriesList.length > 1 && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              {seriesList.map((s) => {
                const active = s.ticker === effectiveFocus;
                return (
                  <button
                    key={s.ticker}
                    type="button"
                    onClick={() => onFocusTickerChange(s.ticker)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.ticker}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
          <span className="inline-flex items-center gap-2">
            <span
              className="w-3.5 h-0.5 rounded-full"
              style={{ backgroundColor: getTickerColor(effectiveFocus) }}
            />
            調整後收盤 ({currency})
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3.5 h-0.5 border-t-2 border-dashed border-amber-600" />
            SMA20 ({focusSummary?.latestSma20 !== null && focusSummary?.latestSma20 !== undefined ? formatPrice(focusSummary.latestSma20, currency) : '資料不足'})
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3.5 h-0.5 border-t-2 border-dotted border-slate-600" />
            SMA50 ({focusSummary?.latestSma50 !== null && focusSummary?.latestSma50 !== undefined ? formatPrice(focusSummary.latestSma50, currency) : '資料不足'})
          </span>
        </div>

        <div className="mt-4 h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={priceChartData} margin={{ top: 10, right: 16, left: 6, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={formatShortDate}
                tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                tickLine={false}
                axisLine={{ stroke: '#CBD5E1' }}
                minTickGap={32}
              />
              <YAxis
                domain={['auto', 'auto']}
                tickFormatter={(v: number) => v.toLocaleString('zh-TW')}
                tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                tickLine={false}
                axisLine={false}
                width={64}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #CBD5E1',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontFamily: 'JetBrains Mono, monospace',
                }}
                formatter={(value: unknown, name: unknown) => {
                  const label =
                    name === 'close' ? '調整後收盤' : name === 'sma20' ? 'SMA20' : 'SMA50';
                  return [
                    typeof value === 'number' ? `${formatPrice(value, currency)} ${currency}` : '—',
                    label,
                  ];
                }}
                labelFormatter={(label: unknown) => `交易日: ${String(label)}`}
              />
              <Line
                type="monotone"
                dataKey="close"
                stroke={getTickerColor(effectiveFocus)}
                strokeWidth={2}
                dot={showDots ? { r: 3.5 } : false}
                activeDot={{ r: 4.5 }}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="sma20"
                stroke="#D97706"
                strokeWidth={1.6}
                strokeDasharray="5 4"
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="sma50"
                stroke="#475569"
                strokeWidth={1.6}
                strokeDasharray="2 3"
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Chart 2 & Chart 3 grid on wide screens */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Chart 2: Normalized Base 100 */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="pb-4 border-b border-slate-100">
            <h2 className="text-lg font-semibold text-slate-900">
              2. 共同起點 100 標準化績效
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              公式：Close / 首日 Close × 100
              <span className="mx-1.5" aria-hidden="true">·</span>
              起點 {dates[0]} = 100.00
              <span className="mx-1.5" aria-hidden="true">·</span>
              {modeCaption}
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
            {seriesList.map((s, idx) => {
              const row = summaryRows.find((r) => r.ticker === s.ticker);
              return (
                <span key={s.ticker} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-3 h-0.5 rounded-full"
                    style={{ backgroundColor: getTickerColor(s.ticker, idx) }}
                  />
                  <span>{s.ticker}</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    ({row ? formatIndex(row.endNormalized100) : '—'})
                  </span>
                </span>
              );
            })}
          </div>

          <div className="mt-4 h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={normalizedChartData} margin={{ top: 10, right: 14, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatShortDate}
                  tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                  minTickGap={34}
                />
                <YAxis
                  domain={['auto', 'auto']}
                  tickFormatter={(v: number) => v.toFixed(0)}
                  tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={false}
                  width={48}
                />
                <ReferenceLine y={100} stroke="#64748B" strokeDasharray="4 4" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #CBD5E1',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                  formatter={(value: unknown, name: unknown) => [
                    typeof value === 'number' ? value.toFixed(2) : '—',
                    String(name),
                  ]}
                  labelFormatter={(label: unknown) => `交易日: ${String(label)}`}
                />
                {seriesList.map((s, idx) => (
                  <Line
                    key={s.ticker}
                    type="monotone"
                    dataKey={s.ticker}
                    stroke={getTickerColor(s.ticker, idx)}
                    strokeWidth={2}
                    dot={showDots ? { r: 3.5 } : false}
                    activeDot={{ r: 4.5 }}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Chart 3: Historical Drawdown */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="pb-4 border-b border-slate-100">
            <h2 className="text-lg font-semibold text-slate-900">
              3. 歷史回撤曲線（Drawdown %）
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              公式：Price / cummax(Price) − 1
              <span className="mx-1.5" aria-hidden="true">·</span>
              單位 %（0% 表示創高）
              <span className="mx-1.5" aria-hidden="true">·</span>
              {modeCaption}
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
            {seriesList.map((s, idx) => {
              const row = summaryRows.find((r) => r.ticker === s.ticker);
              return (
                <span key={s.ticker} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-3 h-0.5 rounded-full"
                    style={{ backgroundColor: getTickerColor(s.ticker, idx) }}
                  />
                  <span>{s.ticker}</span>
                  <span className="font-mono tabular-nums text-red-700">
                    (MDD {row ? formatPercent(row.maxDrawdown) : '—'})
                  </span>
                </span>
              );
            })}
          </div>

          <div className="mt-4 h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={drawdownChartData} margin={{ top: 10, right: 14, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatShortDate}
                  tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                  minTickGap={34}
                />
                <YAxis
                  domain={['auto', 0]}
                  tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                  tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                  axisLine={false}
                  width={50}
                />
                <ReferenceLine y={0} stroke="#64748B" strokeDasharray="4 4" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #CBD5E1',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                  formatter={(value: unknown, name: unknown) => [
                    typeof value === 'number' ? `${value.toFixed(2)}%` : '—',
                    String(name),
                  ]}
                  labelFormatter={(label: unknown) => `交易日: ${String(label)}`}
                />
                {seriesList.map((s, idx) => {
                  const color = getTickerColor(s.ticker, idx);
                  return (
                    <Area
                      key={s.ticker}
                      type="monotone"
                      dataKey={s.ticker}
                      stroke={color}
                      fill={color}
                      fillOpacity={seriesList.length === 1 ? 0.14 : 0.05}
                      strokeWidth={1.8}
                      dot={showDots ? { r: 3.5 } : false}
                      activeDot={{ r: 4.5 }}
                      isAnimationActive={false}
                    />
                  );
                })}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Honest Disclaimer */}
      <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-5 py-3.5 leading-relaxed">
        重要說明：以上圖表僅反映所選期間內之歷史調整後價格統計，不代表未來表現，亦不可解讀為投資預測或交易訊號。
        {dataMode === 'fixture' && ' 目前顯示的是明確標示的離線示範資料（tw_stocks_offline.csv），並非真實市場即時報價。'}
        {dataMode === 'synthetic' && ' 目前顯示的是步驟 6 指定的固定合成驗證序列 [100, 110, 99, 108]。'}
      </p>
    </div>
  );
}
