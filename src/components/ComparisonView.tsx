import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import type { SummaryRow } from '../lib/types.ts';
import { formatIndex, formatPercent, formatPrice } from './Formatters.ts';

type SortKey =
  | 'ticker'
  | 'totalReturn'
  | 'annualizedVolatility'
  | 'maxDrawdown'
  | 'endClose'
  | 'endNormalized100';

interface ComparisonViewProps {
  summaryRows: SummaryRow[];
}

const FORMULA_SPECS = [
  {
    name: '日報酬 (daily_returns / pct_change)',
    formula: 'r_t = (P_t / P_{t-1}) - 1',
    input: '正實數收盤價序列 P[0..n-1]',
    output: '長度 n 序列（索引 0 為 null）',
    edgeCase: '非正價格或 NaN 拋出 PriceDataError',
  },
  {
    name: '共同起點標準化 (normalize_base_100)',
    formula: 'N_t = (P_t / P_0) × 100',
    input: '已對齊共同交易日之收盤價序列',
    output: '首日固定為 100.00 之相對績效指數',
    edgeCase: '空序列或首日 ≤ 0 拋出例外',
  },
  {
    name: '移動平均 (moving_average)',
    formula: 'SMA_w(t) = (1/w) × Σ P_{t-k}, k=0..w-1',
    input: '價格序列與視窗 w（20、50）',
    output: '前 w-1 筆為 null，其後為簡單移動平均',
    edgeCase: '序列長度不足 w 時不崩潰，回傳 null',
  },
  {
    name: '年化波動率 (annualized_volatility)',
    formula: 'σ_ann = std(r_t, ddof=1) × √252',
    input: '價格序列（至少 3 筆 ⇒ 2 筆報酬）',
    output: '小數表示之年化標準差（0.25 = 25%）',
    edgeCase: '報酬筆數 < 2 回傳 null',
  },
  {
    name: '回撤與最大回撤 (drawdown / max_drawdown)',
    formula: 'DD_t = (P_t / cummax(P)_t) - 1 ; MDD = min(DD_t)',
    input: '正實數價格序列',
    output: '≤ 0 之回撤百分比與最大回撤峰值/谷底日期',
    edgeCase: '[100, 110, 99, 108] ⇒ MDD = -10.00%',
  },
  {
    name: '多資產日期對齊 (align_common_dates)',
    formula: 'Inner Join(Date_i for i in tickers)',
    input: '多檔 Verified/Validated 價格序列',
    output: '升冪共同交易日期與等長收盤價字典',
    edgeCase: '無重疊交易日則明確拋出錯誤',
  },
];

export function ComparisonView({ summaryRows }: ComparisonViewProps) {
  const [sortKey, setSortKey] = useState<SortKey>('totalReturn');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const sortedRows = useMemo(() => {
    const copy = [...summaryRows];
    copy.sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];
      if (typeof valA === 'string' && typeof valB === 'string') {
        return sortDir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      const numA = typeof valA === 'number' ? valA : -Infinity;
      const numB = typeof valB === 'number' ? valB : -Infinity;
      return sortDir === 'asc' ? numA - numB : numB - numA;
    });
    return copy;
  }, [summaryRows, sortKey, sortDir]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'ticker' ? 'asc' : 'desc');
    }
  }

  function handleExportCsv() {
    const headers = [
      'ticker',
      'name',
      'currency',
      'start_date',
      'end_date',
      'observations',
      'start_close',
      'end_close',
      'total_return_pct',
      'end_base_100',
      'annualized_volatility_pct',
      'max_drawdown_pct',
      'mdd_peak_date',
      'mdd_trough_date',
      'latest_sma20',
      'latest_sma50',
      'is_fixture',
    ];
    const lines = sortedRows.map((r) =>
      [
        r.ticker,
        r.name,
        r.currency,
        r.startDate,
        r.endDate,
        r.observations,
        r.startClose.toFixed(4),
        r.endClose.toFixed(4),
        (r.totalReturn * 100).toFixed(4),
        r.endNormalized100.toFixed(4),
        r.annualizedVolatility !== null ? (r.annualizedVolatility * 100).toFixed(4) : '',
        (r.maxDrawdown * 100).toFixed(4),
        r.maxDrawdownPeakDate,
        r.maxDrawdownTroughDate,
        r.latestSma20 !== null ? r.latestSma20.toFixed(4) : '',
        r.latestSma50 !== null ? r.latestSma50.toFixed(4) : '',
        String(r.isFixture),
      ].join(',')
    );
    const csvContent = [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'taiwan_stock_comparison.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  function SortIndicator({ column }: { column: SortKey }) {
    if (sortKey !== column) return null;
    return sortDir === 'asc' ? (
      <ArrowUp className="inline w-3 h-3 ml-1" />
    ) : (
      <ArrowDown className="inline w-3 h-3 ml-1" />
    );
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">多標的對齊比較表</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              所有數值均於共同交易日期（Inner Join）下計算，與三張圖表完全一致。
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            匯出 CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4 text-left whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('ticker')} className="hover:text-slate-900 cursor-pointer">
                    標的代號<SortIndicator column="ticker" />
                  </button>
                </th>
                <th className="py-3 px-4 text-left whitespace-nowrap">名稱</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">筆數</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">起日收盤</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('endClose')} className="hover:text-slate-900 cursor-pointer">
                    末日收盤<SortIndicator column="endClose" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('endNormalized100')} className="hover:text-slate-900 cursor-pointer">
                    標準化終值<SortIndicator column="endNormalized100" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('totalReturn')} className="hover:text-slate-900 cursor-pointer">
                    期間報酬<SortIndicator column="totalReturn" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('annualizedVolatility')} className="hover:text-slate-900 cursor-pointer">
                    年化波動<SortIndicator column="annualizedVolatility" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('maxDrawdown')} className="hover:text-slate-900 cursor-pointer">
                    最大回撤<SortIndicator column="maxDrawdown" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">SMA20</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">SMA50</th>
                <th className="py-3 px-4 text-left whitespace-nowrap">均線位置</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedRows.map((row) => (
                <tr key={row.ticker} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                    {row.ticker}
                  </td>
                  <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                    {row.name}
                    <span className="ml-1.5 text-xs text-slate-400">{row.currency}</span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                    {row.observations}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatPrice(row.startClose, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                    {formatPrice(row.endClose, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatIndex(row.endNormalized100)}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                      row.totalReturn >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatPercent(row.totalReturn, true)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatPercent(row.annualizedVolatility)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                    <div>{formatPercent(row.maxDrawdown)}</div>
                    <div className="text-[11px] text-slate-400">
                      {row.maxDrawdownPeakDate.slice(2)} → {row.maxDrawdownTroughDate.slice(2)}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatPrice(row.latestSma20, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatPrice(row.latestSma50, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {row.smaSignalLabel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pure Function Formula Specification */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">分析層純函式規格（步驟 4）</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Python（python_lab/stock_analytics.py）與 TypeScript（src/lib/analytics.ts）採用完全一致的數學定義。
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4 text-left whitespace-nowrap">函式</th>
                <th className="py-3 px-4 text-left whitespace-nowrap">公式</th>
                <th className="py-3 px-4 text-left">輸入</th>
                <th className="py-3 px-4 text-left">輸出</th>
                <th className="py-3 px-4 text-left">邊界條件</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {FORMULA_SPECS.map((spec) => (
                <tr key={spec.name} className="align-top">
                  <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{spec.name}</td>
                  <td className="py-3 px-4 font-mono text-xs text-blue-800 whitespace-nowrap">{spec.formula}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{spec.input}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{spec.output}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{spec.edgeCase}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
