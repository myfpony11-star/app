import { useState } from 'react';
import { CheckCircle2, Play, XCircle } from 'lucide-react';
import {
  computeDailyReturns,
  computeDrawdownSeries,
  computeNormalizedBase100,
  runTypeScriptAnalyticsTests,
} from '../lib/analytics.ts';
import type { PythonTestRunResponse, TestCaseResult } from '../lib/types.ts';

const SYNTH_PRICES = [100, 110, 99, 108];

export function TestsView() {
  const [tsResults, setTsResults] = useState<TestCaseResult[]>(() => runTypeScriptAnalyticsTests());
  const [pyResult, setPyResult] = useState<PythonTestRunResponse | null>(null);
  const [runningPy, setRunningPy] = useState(false);
  const [pyError, setPyError] = useState<string | null>(null);

  const synthNorm = computeNormalizedBase100(SYNTH_PRICES);
  const synthRet = computeDailyReturns(SYNTH_PRICES);
  const synthDd = computeDrawdownSeries(SYNTH_PRICES);

  const synthBreakdown = SYNTH_PRICES.map((price, idx) => {
    const cummax = Math.max(...SYNTH_PRICES.slice(0, idx + 1));
    return {
      step: idx + 1,
      price,
      ret: synthRet[idx],
      norm: synthNorm[idx],
      cummax,
      dd: synthDd[idx],
    };
  });

  const tsPassedCount = tsResults.filter((r) => r.passed).length;

  function handleRunTsTests() {
    setTsResults(runTypeScriptAnalyticsTests());
  }

  async function handleRunPythonTests() {
    setRunningPy(true);
    setPyError(null);
    try {
      const resp = await fetch('/api/run-python-tests', { method: 'POST' });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as PythonTestRunResponse;
      setPyResult(data);
    } catch (err) {
      setPyError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningPy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Synthetic Sequence [100, 110, 99, 108] Exact Breakdown */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            固定合成價格 [100, 110, 99, 108] 逐日計算核對（步驟 6）
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            以手算可得的合成價格序列驗證標準化終值與最大回撤（MDD = (99 / 110) − 1 = −10.00%）。
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-4 text-left">日序</th>
                <th className="py-2.5 px-4 text-right">收盤價 P_t</th>
                <th className="py-2.5 px-4 text-right">日報酬 pct_change</th>
                <th className="py-2.5 px-4 text-right">標準化 (起點=100)</th>
                <th className="py-2.5 px-4 text-right">歷史新高 cummax</th>
                <th className="py-2.5 px-4 text-right">回撤 Drawdown</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {synthBreakdown.map((row) => (
                <tr key={row.step}>
                  <td className="py-2.5 px-4 text-slate-700">Day {row.step}</td>
                  <td className="py-2.5 px-4 text-right text-slate-900 font-medium">{row.price.toFixed(2)}</td>
                  <td className="py-2.5 px-4 text-right text-slate-700">
                    {row.ret === null
                      ? '—'
                      : `${row.ret >= 0 ? '+' : ''}${(row.ret * 100).toFixed(2)}%`}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">{row.norm.toFixed(2)}</td>
                  <td className="py-2.5 px-4 text-right text-slate-700">{row.cummax.toFixed(2)}</td>
                  <td
                    className={`py-2.5 px-4 text-right font-medium ${
                      row.dd <= -0.0999 ? 'text-red-700' : 'text-slate-700'
                    }`}
                  >
                    {(row.dd * 100).toFixed(2)}%
                    {Math.abs(row.dd - -0.1) < 1e-9 && (
                      <span className="ml-2 font-sans text-xs text-red-700">（最大回撤）</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Real Python unittest Runner */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Python 離線單元測試執行器
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              於伺服器端實際執行 <code className="font-mono">python3 python_lab/test_stock_analytics.py</code>；未執行前不會顯示通過。
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunPythonTests}
            disabled={runningPy}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {runningPy ? '執行中...' : '執行 Python 測試'}
          </button>
        </div>

        <div className="p-6">
          {pyError && (
            <div className="mb-4 p-4 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
              執行失敗：{pyError}
            </div>
          )}

          {!pyResult ? (
            <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
              尚未執行 Python 測試。請點擊右上方「執行 Python 測試」以取得真實執行證據。
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className={`font-semibold inline-flex items-center gap-1.5 ${pyResult.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                  {pyResult.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  {pyResult.ok ? '全部通過 (Exit 0)' : `失敗 (Exit ${pyResult.exitCode})`}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{pyResult.parsedTests.length} 個測試案例</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{pyResult.durationMs} ms</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{new Date(pyResult.executedAt).toLocaleString('zh-TW')}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {pyResult.parsedTests.map((t) => (
                  <div
                    key={t.name}
                    className="flex items-center justify-between px-3.5 py-2 border border-slate-200 rounded-lg text-xs"
                  >
                    <span className="font-mono text-slate-800 truncate pr-2">{t.name}</span>
                    <span
                      className={`font-medium whitespace-nowrap shrink-0 ${
                        t.status === 'ok'
                          ? 'text-emerald-700'
                          : t.status === 'skip'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {t.status === 'ok' ? 'PASS' : t.status.toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500 mb-1.5">原始輸出 ({pyResult.command})</p>
                <pre className="p-4 bg-slate-950 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed whitespace-pre-wrap">
                  {[pyResult.stdout, pyResult.stderr].filter(Boolean).join('\n').trim()}
                </pre>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Client-side TypeScript Parity Tests */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              網頁端 TypeScript 一致性測試（{tsPassedCount} / {tsResults.length} 通過）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              確認瀏覽器計算引擎與 Python 分析函式結果一致。
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunTsTests}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            重新執行
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-4 text-left">狀態</th>
                <th className="py-2.5 px-4 text-left">測試案例</th>
                <th className="py-2.5 px-4 text-left">預期結果</th>
                <th className="py-2.5 px-4 text-left">實際結果</th>
                <th className="py-2.5 px-4 text-right">耗時</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {tsResults.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 px-4 whitespace-nowrap font-medium">
                    <span className={r.passed ? 'text-emerald-700' : 'text-red-700'}>
                      {r.passed ? '通過' : '失敗'}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{r.name}</div>
                    <div className="text-slate-500 mt-0.5">{r.description}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-600">{r.expected}</td>
                  <td className="py-3 px-4 font-mono text-slate-800">{r.actual}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {r.durationMs.toFixed(2)} ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
