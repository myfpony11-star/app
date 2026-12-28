import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { LabArtifact } from '../lib/types.ts';

const STEP_SUMMARY = [
  {
    step: '步驟 1：理解資源（yfinance）',
    content:
      '核心套件 ranaroussi/yfinance（授權：Apache-2.0，官方文件：ranaroussi.github.io/yfinance）。主要 API 為 yf.Ticker(symbol).history(period, auto_adjust=True)、yf.Tickers 與 yf.download()。核心依賴包含 pandas、numpy、requests、curl_cffi、beautifulsoup4、lxml、peewee、platformdirs、protobuf、pytz、websockets。本地環境僅內建 Python 3.11.2 標準函式庫，未預裝 yfinance/pandas/matplotlib/pytest，亦無本地 clone，故核心分析函式與測試皆以純標準庫獨立驗證。',
  },
  {
    step: '步驟 2：需求規格與非目標',
    content:
      '預設標的 2330.TW、2317.TW、0050.TW，支援自訂期間 3mo/6mo/1y/2y/5y。驗收條件：輸出調整後收盤價與 SMA20/50、共同起點 100 標準化績效、年化波動率、最大回撤與比較表。非目標：不執行任何下單交易、不提供投資顧問建議、不將歷史績效視為未來預測。',
  },
  {
    step: '步驟 3：資料層設計',
    content:
      'Python 層實作 fetch_prices(ticker, period)（呼叫 history(auto_adjust=True)），網頁後端 /api/prices 對應呼叫 Yahoo Finance Chart API 之 adjclose。嚴格檢查空資料、Close 欄位、日期升冪排序、重複日期、NaN 與非正價格。外部連線失敗時明確拋出錯誤，絕不偷偷改用假資料；另設明確標示的離線示範資料 fixture（is_fixture=true）。',
  },
  {
    step: '步驟 4–5：分析層與視覺化',
    content:
      '純函式涵蓋 pct_change、Close/首日Close×100、SMA20/50、std(ddof=1)×√252、min(price/cummax−1) 與共同交易日 Inner Join。圖表固定三張（調整後價格與 SMA、標準化 100、歷史回撤），明確標示日期、幣別、資料來源與模式。',
  },
  {
    step: '步驟 6–8：測試、審查與交付',
    content:
      '已建立 Python unittest（python_lab/test_stock_analytics.py）與 TypeScript 一致性測試，覆蓋 [100, 110, 99, 108] 標準化與最大回撤 -10%、空資料、短序列、NaN、非正價格、重複日期與對齊。所有程式碼不含金鑰或敏感個資；目前工作目錄非 Git repository，若移至本地 repo 交付，請先執行 git status 與 git diff 檢查後以 commit message: "feat: add stock analytics lab" 提交。',
  },
];

export function DocsView() {
  const [artifacts, setArtifacts] = useState<LabArtifact[]>([]);
  const [selectedId, setSelectedId] = useState<string>('stock_analytics');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/artifacts')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ items: LabArtifact[] }>;
      })
      .then((data) => {
        if (!active) return;
        setArtifacts(data.items);
        if (data.items.length > 0) {
          setSelectedId(data.items[0].id);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const current = artifacts.find((a) => a.id === selectedId) ?? artifacts[0] ?? null;

  function handleDownload(artifact: LabArtifact) {
    const blob = new Blob([artifact.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = artifact.title;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        <div className="px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">實驗步驟摘要與審查清單（步驟 1–8）</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            記錄 yfinance 來源證據、環境限制、公式規格與交付建議。
          </p>
        </div>
        {STEP_SUMMARY.map((item) => (
          <div key={item.step} className="px-6 py-4 grid grid-cols-1 lg:grid-cols-4 gap-2 lg:gap-6">
            <h3 className="text-sm font-semibold text-slate-900">{item.step}</h3>
            <p className="lg:col-span-3 text-sm text-slate-600 leading-relaxed">{item.content}</p>
          </div>
        ))}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Python 實驗室與交付檔案</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              檢視或下載完整的 Python 程式碼、Jupyter Notebook、離線 fixture CSV 與 README。
            </p>
          </div>
          {current && (
            <button
              type="button"
              onClick={() => handleDownload(current)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              下載 {current.title}
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-6 text-sm text-slate-500">讀取實驗室檔案中...</div>
        ) : error ? (
          <div className="p-6 text-sm text-red-700">讀取失敗：{error}</div>
        ) : (
          <div>
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
              {artifacts.map((art) => {
                const active = art.id === selectedId;
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => setSelectedId(art.id)}
                    className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {art.title}
                  </button>
                );
              })}
            </div>
            {current && (
              <div className="p-4">
                <div className="mb-2 flex items-center justify-between text-xs text-slate-500 font-mono">
                  <span>{current.path}</span>
                  <span>{(current.sizeBytes / 1024).toFixed(1)} KB</span>
                </div>
                <pre className="p-4 bg-slate-950 text-slate-100 rounded-lg text-xs font-mono overflow-auto max-h-[520px] leading-relaxed">
                  {current.id === 'fixture_csv'
                    ? `${current.content.split('\n').slice(0, 45).join('\n')}\n...（以下省略，請點擊右上角下載完整檔案）`
                    : current.content}
                </pre>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
