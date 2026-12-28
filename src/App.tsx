import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, Plus, RefreshCw, X } from 'lucide-react';
import { ChartsView } from './components/ChartsView.tsx';
import { ComparisonView } from './components/ComparisonView.tsx';
import { DocsView } from './components/DocsView.tsx';
import { TestsView } from './components/TestsView.tsx';
import {
  alignCommonDates,
  buildSummaryTable,
  buildSyntheticLabSeries,
  getTickerColor,
  getTickerDisplayName,
} from './lib/analytics.ts';
import type {
  ActiveTab,
  DataMode,
  SupportedPeriod,
  TickerSeries,
} from './lib/types.ts';
import { PERIOD_OPTIONS } from './lib/types.ts';

const DEFAULT_TICKERS = ['2330.TW', '2317.TW', '0050.TW'];

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'charts', label: '分析圖表' },
  { id: 'table', label: '指標與比較' },
  { id: 'tests', label: '測試驗證' },
  { id: 'docs', label: '實驗文件' },
];

interface ApiErrorPayload {
  error?: string;
  detail?: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('charts');
  const [dataMode, setDataMode] = useState<DataMode>('fixture');
  const [period, setPeriod] = useState<SupportedPeriod>('1y');
  const [tickers, setTickers] = useState<string[]>(DEFAULT_TICKERS);
  const [customTickerInput, setCustomTickerInput] = useState('');
  const [focusTicker, setFocusTicker] = useState<string>('2330.TW');

  const [seriesList, setSeriesList] = useState<TickerSeries[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  const loadData = useCallback(
    async (mode: DataMode, targetTickers: string[], targetPeriod: SupportedPeriod) => {
      setLoading(true);
      setErrorMessage(null);
      setErrorDetail(null);

      try {
        if (mode === 'synthetic') {
          const synth = buildSyntheticLabSeries();
          setSeriesList([synth]);
          setFocusTicker(synth.ticker);
          return;
        }

        const activeList = targetTickers.length > 0 ? targetTickers : DEFAULT_TICKERS;
        const endpoint = mode === 'live' ? '/api/prices' : '/api/fixture';

        const results = await Promise.all(
          activeList.map(async (ticker) => {
            const url = `${endpoint}?ticker=${encodeURIComponent(ticker)}&period=${encodeURIComponent(targetPeriod)}`;
            const resp = await fetch(url);
            if (!resp.ok) {
              let payload: ApiErrorPayload = {};
              try {
                payload = (await resp.json()) as ApiErrorPayload;
              } catch {
                // fallback message below
              }
              const errMsg = payload.error || `${ticker}: HTTP ${resp.status} 資料讀取失敗`;
              const errDet =
                payload.detail ||
                (mode === 'live'
                  ? '外部資料擷取失敗，系統不會偷偷改用假資料。'
                  : '離線示範資料僅收錄 2330.TW、2317.TW、0050.TW。');
              const err = new Error(errMsg) as Error & { detail?: string };
              err.detail = errDet;
              throw err;
            }
            return (await resp.json()) as TickerSeries;
          })
        );

        // Verify common dates exist before updating UI state
        alignCommonDates(results);
        setSeriesList(results);
        setFocusTicker((prev) =>
          results.some((r) => r.ticker === prev) ? prev : results[0].ticker
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const det =
          err instanceof Error && 'detail' in err && typeof err.detail === 'string'
            ? err.detail
            : null;
        setSeriesList([]);
        setErrorMessage(msg);
        setErrorDetail(det);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadData(dataMode, tickers, period);
  }, [dataMode, tickers, period, loadData]);

  const aligned = useMemo(() => {
    if (seriesList.length === 0) return null;
    try {
      return alignCommonDates(seriesList);
    } catch {
      return null;
    }
  }, [seriesList]);

  const summaryRows = useMemo(() => {
    if (!aligned || seriesList.length === 0) return [];
    return buildSummaryTable(seriesList, aligned.dates, aligned.alignedByTicker);
  }, [aligned, seriesList]);

  function handleAddTicker(e: FormEvent) {
    e.preventDefault();
    const cleaned = customTickerInput.trim().toUpperCase();
    if (!cleaned) return;
    if (!/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(cleaned)) {
      setErrorMessage(`無效的股票代號格式：${cleaned}`);
      setErrorDetail('範例：2330.TW、2454.TW、0050.TW、AAPL');
      return;
    }
    setCustomTickerInput('');
    if (!tickers.includes(cleaned)) {
      const next = [...tickers, cleaned];
      setTickers(next);
      // Custom tickers outside default offline CSV require live Yahoo mode
      if (!DEFAULT_TICKERS.includes(cleaned) && dataMode === 'fixture') {
        setDataMode('live');
      }
    }
  }

  function handleRemoveTicker(ticker: string) {
    if (tickers.length <= 1) return;
    const next = tickers.filter((t) => t !== ticker);
    setTickers(next);
  }

  const metaSource = seriesList[0]?.source ?? (dataMode === 'live' ? 'Yahoo Finance' : 'Offline Fixture');
  const metaCurrency = seriesList[0]?.currency ?? 'TWD';

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A]">
      {/* Sticky Top Bar (Strict 3-zone contract) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('charts')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            台股分析實驗室
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                    active
                      ? 'text-slate-900 border-blue-700'
                      : 'border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => void loadData(dataMode, tickers, period)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            執行分析
          </button>
        </div>

        {/* Mobile navigation row */}
        <nav className="md:hidden border-t border-slate-100 px-3 py-1.5 flex items-center gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-slate-100 text-slate-900' : 'text-slate-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-[1360px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Workspace Control Bar (visible on charts & table views) */}
        {(activeTab === 'charts' || activeTab === 'table') && (
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              {/* Data Mode Segmented Control */}
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-medium text-slate-500 whitespace-nowrap">資料模式</span>
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { value: 'fixture', label: '離線示範資料' },
                      { value: 'live', label: '即時 Yahoo 資料' },
                      { value: 'synthetic', label: '合成驗證 [100,110,99,108]' },
                    ] as const
                  ).map((opt) => {
                    const active = dataMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDataMode(opt.value)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Period Segmented Control */}
              {dataMode !== 'synthetic' && (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-medium text-slate-500 whitespace-nowrap">分析期間</span>
                  <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                    {PERIOD_OPTIONS.map((opt) => {
                      const active = period === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setPeriod(opt.value)}
                          className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Ticker Selector Row */}
            {dataMode !== 'synthetic' && (
              <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-slate-500 mr-1 whitespace-nowrap">分析標的</span>
                  {tickers.map((ticker, idx) => (
                    <span
                      key={ticker}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap"
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: getTickerColor(ticker, idx) }}
                      />
                      <span className="font-mono">{ticker}</span>
                      <span className="text-slate-500">{getTickerDisplayName(ticker)}</span>
                      {tickers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveTicker(ticker)}
                          aria-label={`移除 ${ticker}`}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>

                <form onSubmit={handleAddTicker} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customTickerInput}
                    onChange={(e) => setCustomTickerInput(e.target.value)}
                    placeholder="新增代號，如 2454.TW"
                    className="w-44 px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white placeholder:font-sans placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    新增
                  </button>
                </form>
              </div>
            )}

            {/* Clean Unboxed Metadata Line (Zero-pill discipline) */}
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>
                模式：
                <strong className="font-medium text-slate-700">
                  {dataMode === 'live'
                    ? '即時報價'
                    : dataMode === 'synthetic'
                      ? '合成驗證'
                      : '離線示範 (Fixture)'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>幣別：{metaCurrency}</span>
              {aligned && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    區間：{aligned.dates[0]} ~ {aligned.dates[aligned.dates.length - 1]}（{aligned.dates.length} 日）
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>來源：{metaSource}</span>
            </div>
          </section>
        )}

        {/* Explicit Error Banner (NO silent fallback to fake data) */}
        {(activeTab === 'charts' || activeTab === 'table') && errorMessage && (
          <section className="bg-white border border-red-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-red-800">{errorMessage}</h3>
                {errorDetail && (
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{errorDetail}</p>
                )}
              </div>
            </div>
            {dataMode === 'live' && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadData('live', tickers, period)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  重試即時擷取
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTickers(DEFAULT_TICKERS);
                    setDataMode('fixture');
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  改用離線示範資料
                </button>
              </div>
            )}
          </section>
        )}

        {/* Main Content Views */}
        {(activeTab === 'charts' || activeTab === 'table') && loading && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              ))}
            </div>
            <div className="h-[360px] bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
        )}

        {activeTab === 'charts' && !loading && aligned && seriesList.length > 0 && (
          <ChartsView
            seriesList={seriesList}
            dates={aligned.dates}
            alignedByTicker={aligned.alignedByTicker}
            summaryRows={summaryRows}
            focusTicker={focusTicker}
            onFocusTickerChange={setFocusTicker}
            dataMode={dataMode}
          />
        )}

        {activeTab === 'table' && !loading && summaryRows.length > 0 && (
          <ComparisonView summaryRows={summaryRows} />
        )}

        {activeTab === 'tests' && <TestsView />}

        {activeTab === 'docs' && <DocsView />}
      </main>

      <footer className="max-w-[1360px] mx-auto px-4 sm:px-6 py-8 border-t border-slate-200 mt-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500">
          <span>台股分析實驗室 · 教學與研究用途 · 不進行交易亦非投資建議</span>
          <span>資料來源規格參考 ranaroussi/yfinance (Apache-2.0)</span>
        </div>
      </footer>
    </div>
  );
}
