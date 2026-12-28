# 台股分析實驗室（Taiwan Stock Analytics Lab）

本專案整合 **互動式網頁分析實驗室（React + TypeScript + Express）** 與 **可獨立執行的 Python 教學實驗室（`python_lab/`）**，預設比較台股三檔核心標的：`2330.TW`（台積電）、`2317.TW`（鴻海）、`0050.TW`（元大台灣50）。

## 資料來源與授權

- **Python 套件參考**：[`ranaroussi/yfinance`](https://github.com/ranaroussi/yfinance)（授權：**Apache-2.0**）
- **官方文件**：https://ranaroussi.github.io/yfinance/
- **網頁版即時資料代理**：後端 `server.ts` `/api/prices` 呼叫 Yahoo Finance 公開 Chart API（使用 `adjclose` 對應 `auto_adjust=True`），失敗時明確回傳錯誤，**不會靜默改用假資料**。
- **離線示範資料**：`python_lab/fixtures/tw_stocks_offline.csv` 為明確標示的合成示範資料（`is_fixture=true`），僅供離線教學與可重現測試使用，非真實報價。

## 重要資料限制

1. Yahoo Finance 屬非官方公開端點，可能因限流（HTTP 429）、網路限制或欄位變動而失敗。
2. `auto_adjust=True` 會依除權息與分割回溯調整 OHLC 價格，適合總報酬比較，但與當日新聞報價（未還原價）不同。
3. 多標的比較前必須以 **共同交易日期（Inner Join）** 對齊，否則報酬與相關性比較會失真。
4. **不可將歷史績效稱為未來預測**；本專案不進行交易，也不構成投資建議。

## 環境安裝與執行

### 1. 互動式網頁版

```bash
npm install
npm run dev
```

瀏覽 `http://localhost:3000`。

### 2. Python 教學實驗室

```bash
# 核心純函式與離線測試（僅需 Python 3.10+ 標準函式庫）
python3 python_lab/test_stock_analytics.py

# 若需在本地執行 yfinance 即時抓價與 Notebook 繪圖
pip install yfinance pandas numpy matplotlib pytest
pytest python_lab/test_stock_analytics.py
jupyter notebook python_lab/stock_analytics_lab.ipynb
```

## 分析公式

| 指標 | 公式 | 說明 |
| --- | --- | --- |
| 日報酬 (`pct_change`) | $r_t = \frac{P_t}{P_{t-1}} - 1$ | 首筆為 `None` / `null` |
| 共同起點標準化 | $N_t = \frac{P_t}{P_0} \times 100$ | 所有標的對齊共同首日後歸一化 |
| 移動平均 (`SMA20`/`SMA50`) | $SMA_w(t) = \frac{1}{w}\sum_{k=0}^{w-1} P_{t-k}$ | 未滿視窗長度回傳 `None` |
| 年化波動率 | $\sigma_{ann} = \text{std}_{ddof=1}(r_t) \times \sqrt{252}$ | 需至少 2 筆報酬（3 筆價格） |
| 歷史回撤 | $DD_t = \frac{P_t}{\max_{0 \le k \le t} P_k} - 1$ | 數值恆 $\le 0$ |
| 最大回撤 (`MDD`) | $MDD = \min_t DD_t$ | `[100, 110, 99, 108]` 對應 `-10.00%` |

## 離線測試項目

- 固定合成價格 `[100, 110, 99, 108]` 驗證標準化與最大回撤 `-10%`
- 空資料拒絕
- 短序列（SMA20/50 與波動率安全回傳 `None`）
- 缺值 / `NaN` 拒絕
- 非正價格（`0`、負數）拒絕
- 重複日期拒絕
- 未排序日期自動排序與嚴格檢查
- 多標的共同交易日期對齊（Inner Join）
- 離線 fixture CSV 完整性驗證

## 商業解讀重點

- **標準化績效**用來比較相同起點下的累積回報差異，避免股價高低（如台積電 vs 0050）造成的視覺誤判。
- **年化波動率**與**最大回撤**衡量承擔的歷史風險幅度；高報酬往往伴隨較大回撤，需合併評估。
- **SMA20 / SMA50** 反映中短期均線位置，僅具滯後描述意義，無法保證未來趨勢。

## 版本交付提醒

本專案不包含 API 金鑰或敏感原始資料。若在本地 Git repo 交付，請先執行 `git status` 與 `git diff` 審查後，再以以下訊息提交：

```bash
git commit -m "feat: add stock analytics lab"
```
