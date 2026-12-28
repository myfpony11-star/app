"""
Taiwan Stock Analytics Lab - Data & Pure Analytics Layer.

Matches Steps 3 and 4 of the Taiwan Stock Analytics Lab specification:
- Data layer: fetch_prices(ticker, period) using yfinance history(auto_adjust=True)
  with strict validation (empty data, Close column, date sorting, duplicate dates,
  non-positive prices, missing values). External failures raise clear exceptions
  and NEVER silently fall back to synthetic/mock data.
- Offline fixture loader: explicitly labeled load_offline_fixture(csv_path, ticker)
  for reproducible offline testing and teaching demos.
- Pure analytics layer: stdlib-only functions with explicit formulas, inputs, and
  outputs so tests can run even in environments without pandas/numpy/yfinance.
"""

from __future__ import annotations

import csv
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple


DEFAULT_TICKERS: Tuple[str, ...] = ("2330.TW", "2317.TW", "0050.TW")
SUPPORTED_PERIODS: Tuple[str, ...] = ("3mo", "6mo", "1y", "2y", "5y")
TRADING_DAYS_PER_YEAR: int = 252


class PriceDataError(ValueError):
    """Raised when market price data fails schema, integrity, or fetch checks."""


@dataclass(frozen=True)
class PricePoint:
    """Single validated daily adjusted closing price observation."""

    date: str  # ISO YYYY-MM-DD
    close: float
    open: Optional[float] = None
    high: Optional[float] = None
    low: Optional[float] = None
    volume: Optional[int] = None


@dataclass(frozen=True)
class ValidatedSeries:
    """Validated, strictly ascending, duplicate-free daily price series."""

    ticker: str
    period: str
    currency: str
    source: str
    is_fixture: bool
    points: Tuple[PricePoint, ...]


def validate_price_points(
    rows: Sequence[PricePoint],
    ticker: str,
    *,
    allow_sort: bool = True,
) -> Tuple[PricePoint, ...]:
    """
    Validate a sequence of PricePoint records.

    Checks performed:
    1. Non-empty series.
    2. Valid date strings and finite numeric Close values (no NaN/Inf/None).
    3. Strictly positive Close prices (> 0).
    4. No duplicate trading dates.
    5. Chronological ascending order (sorted if allow_sort=True, else error).
    """
    if not rows:
        raise PriceDataError(f"{ticker}: 資料為空 (empty price series)")

    seen_dates = set()
    cleaned: List[PricePoint] = []

    for idx, row in enumerate(rows):
        if not row.date or not isinstance(row.date, str):
            raise PriceDataError(f"{ticker}: 第 {idx} 筆缺少有效日期")
        if row.date in seen_dates:
            raise PriceDataError(f"{ticker}: 偵測到重複日期 {row.date}")
        seen_dates.add(row.date)

        if row.close is None or isinstance(row.close, bool):
            raise PriceDataError(f"{ticker}: {row.date} 缺少 Close 收盤價")
        try:
            close_val = float(row.close)
        except (TypeError, ValueError) as exc:
            raise PriceDataError(f"{ticker}: {row.date} Close 無法轉為數值: {row.close}") from exc

        if not math.isfinite(close_val):
            raise PriceDataError(f"{ticker}: {row.date} Close 為 NaN 或 Inf")
        if close_val <= 0:
            raise PriceDataError(f"{ticker}: {row.date} 偵測到非正價格 {close_val}")

        cleaned.append(
            PricePoint(
                date=row.date,
                close=close_val,
                open=row.open,
                high=row.high,
                low=row.low,
                volume=row.volume,
            )
        )

    is_sorted = all(cleaned[i].date < cleaned[i + 1].date for i in range(len(cleaned) - 1))
    if not is_sorted:
        if not allow_sort:
            raise PriceDataError(f"{ticker}: 日期未依遞增順序排列")
        cleaned.sort(key=lambda p: p.date)

    return tuple(cleaned)


def fetch_prices(ticker: str, period: str = "1y") -> ValidatedSeries:
    """
    Fetch split- and dividend-adjusted historical prices via yfinance.

    Calls yf.Ticker(ticker).history(period=period, auto_adjust=True).
    Never silently falls back to offline/synthetic data when yfinance is
    missing or when Yahoo Finance returns an error or empty DataFrame.
    """
    clean_ticker = ticker.strip().upper()
    if not clean_ticker:
        raise PriceDataError("ticker 不可為空")
    if period not in SUPPORTED_PERIODS:
        raise PriceDataError(f"不支援的期間 '{period}'，請使用 {SUPPORTED_PERIODS}")

    try:
        import yfinance as yf  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "未安裝 yfinance 套件。請先執行 pip install yfinance pandas numpy matplotlib；"
            "若要離線測試，請改為明確呼叫 load_offline_fixture()。"
        ) from exc

    try:
        history = yf.Ticker(clean_ticker).history(period=period, auto_adjust=True)
    except Exception as exc:
        raise PriceDataError(
            f"外部資料擷取失敗 ({clean_ticker}, period={period}): {exc}。"
            "未自動切換為假資料。"
        ) from exc

    if history is None or getattr(history, "empty", True):
        raise PriceDataError(
            f"{clean_ticker}: yfinance 回傳空資料 (period={period})。"
            "請確認代號、網路或 Yahoo Finance 速率限制。"
        )

    if "Close" not in history.columns:
        raise PriceDataError(f"{clean_ticker}: 回傳欄位缺少 'Close'")

    if history.index.has_duplicates:
        dup_count = int(history.index.duplicated().sum())
        raise PriceDataError(f"{clean_ticker}: 偵測到 {dup_count} 筆重複日期索引")

    history = history.sort_index()
    points: List[PricePoint] = []
    for idx, row in history.iterrows():
        date_str = idx.strftime("%Y-%m-%d")
        close_raw = row["Close"]
        close_val = float(close_raw) if close_raw is not None else float("nan")
        points.append(
            PricePoint(
                date=date_str,
                close=close_val,
                open=float(row["Open"]) if "Open" in row and math.isfinite(float(row["Open"])) else None,
                high=float(row["High"]) if "High" in row and math.isfinite(float(row["High"])) else None,
                low=float(row["Low"]) if "Low" in row and math.isfinite(float(row["Low"])) else None,
                volume=int(row["Volume"]) if "Volume" in row and math.isfinite(float(row["Volume"])) else None,
            )
        )

    validated = validate_price_points(points, clean_ticker, allow_sort=False)
    return ValidatedSeries(
        ticker=clean_ticker,
        period=period,
        currency="TWD" if clean_ticker.endswith((".TW", ".TWO")) else "UNKNOWN",
        source="Yahoo Finance via yfinance (auto_adjust=True)",
        is_fixture=False,
        points=validated,
    )


def load_offline_fixture(
    csv_path: str | Path,
    ticker: str,
    period: str = "1y",
) -> ValidatedSeries:
    """
    Explicitly load offline fixture data from CSV for reproducible demos/tests.

    Required CSV columns: date, ticker, close
    Optional columns: open, high, low, volume
    """
    path = Path(csv_path)
    if not path.exists():
        raise PriceDataError(f"找不到離線 fixture 檔案: {path}")

    clean_ticker = ticker.strip().upper()
    rows: List[PricePoint] = []

    with path.open("r", encoding="utf-8") as fh:
        reader = csv.DictReader(line for line in fh if not line.startswith("#"))
        if not reader.fieldnames or not {"date", "ticker", "close"}.issubset(set(reader.fieldnames)):
            raise PriceDataError("Fixture CSV 缺少必要欄位: date, ticker, close")
        for record in reader:
            if record["ticker"].strip().upper() != clean_ticker:
                continue
            rows.append(
                PricePoint(
                    date=record["date"].strip(),
                    close=float(record["close"]) if record["close"] not in ("", None) else float("nan"),
                    open=float(record["open"]) if record.get("open") else None,
                    high=float(record["high"]) if record.get("high") else None,
                    low=float(record["low"]) if record.get("low") else None,
                    volume=int(record["volume"]) if record.get("volume") else None,
                )
            )

    validated = validate_price_points(rows, clean_ticker, allow_sort=True)
    return ValidatedSeries(
        ticker=clean_ticker,
        period=period,
        currency="TWD" if clean_ticker.endswith((".TW", ".TWO")) else "UNKNOWN",
        source="Offline Synthetic Fixture (示範用，非即時報價)",
        is_fixture=True,
        points=validated,
    )


# ---------------------------------------------------------------------------
# Pure Analysis Layer (Step 4)
# Every function documents its formula, inputs, and outputs.
# ---------------------------------------------------------------------------


def daily_returns(prices: Sequence[float]) -> List[Optional[float]]:
    """
    Formula: r_t = (P_t / P_{t-1}) - 1   (equivalent to pandas pct_change)
    Input:   Sequence of strictly positive floats [P_0, P_1, ..., P_{n-1}]
    Output:  List of length n where index 0 is None and index t >= 1 is r_t.
    """
    if not prices:
        return []
    result: List[Optional[float]] = [None]
    for i in range(1, len(prices)):
        prev = float(prices[i - 1])
        curr = float(prices[i])
        if not (math.isfinite(prev) and math.isfinite(curr)) or prev <= 0 or curr <= 0:
            raise PriceDataError(f"無效價格於索引 {i}: prev={prev}, curr={curr}")
        result.append((curr / prev) - 1.0)
    return result


def normalize_base_100(prices: Sequence[float]) -> List[float]:
    """
    Formula: N_t = (P_t / P_0) * 100
    Input:   Non-empty sequence of strictly positive floats.
    Output:  List of floats anchored at 100.0 on the first observation.
    """
    if not prices:
        raise PriceDataError("不可對空序列進行標準化")
    base = float(prices[0])
    if not math.isfinite(base) or base <= 0:
        raise PriceDataError(f"首日價格必須為正有限數值，收到 {base}")
    out: List[float] = []
    for i, raw in enumerate(prices):
        val = float(raw)
        if not math.isfinite(val) or val <= 0:
            raise PriceDataError(f"第 {i} 筆價格無效: {val}")
        out.append((val / base) * 100.0)
    return out


def moving_average(prices: Sequence[float], window: int) -> List[Optional[float]]:
    """
    Formula: SMA_w(t) = (1 / w) * sum_{k=0}^{w-1} P_{t-k}
    Input:   Sequence of prices and positive integer window (e.g. 20 or 50).
    Output:  List of length n where indices < window - 1 are None.
    """
    if window <= 0:
        raise ValueError("window 必須為正整數")
    out: List[Optional[float]] = []
    running_sum = 0.0
    for i, raw in enumerate(prices):
        val = float(raw)
        if not math.isfinite(val) or val <= 0:
            raise PriceDataError(f"第 {i} 筆價格無效: {val}")
        running_sum += val
        if i >= window:
            running_sum -= float(prices[i - window])
        if i >= window - 1:
            out.append(running_sum / window)
        else:
            out.append(None)
    return out


def annualized_volatility(
    prices: Sequence[float],
    trading_days: int = TRADING_DAYS_PER_YEAR,
) -> Optional[float]:
    """
    Formula: sigma_ann = std_sample(r_t, ddof=1) * sqrt(252)
    Input:   Sequence of prices (requires at least 3 prices => 2 returns for ddof=1).
    Output:  Annualized volatility as decimal (e.g. 0.25 = 25%), or None if insufficient data.
    """
    rets = [r for r in daily_returns(prices) if r is not None]
    if len(rets) < 2:
        return None
    mean_r = sum(rets) / len(rets)
    variance = sum((r - mean_r) ** 2 for r in rets) / (len(rets) - 1)
    return math.sqrt(variance) * math.sqrt(trading_days)


def drawdown_series(prices: Sequence[float]) -> List[float]:
    """
    Formula: DD_t = (P_t / max_{0<=k<=t}(P_k)) - 1
    Input:   Non-empty sequence of strictly positive prices.
    Output:  List of drawdowns in decimal (<= 0.0).
    """
    if not prices:
        raise PriceDataError("不可對空序列計算回撤")
    peak = -math.inf
    result: List[float] = []
    for i, raw in enumerate(prices):
        val = float(raw)
        if not math.isfinite(val) or val <= 0:
            raise PriceDataError(f"第 {i} 筆價格無效: {val}")
        if val > peak:
            peak = val
        result.append((val / peak) - 1.0)
    return result


def max_drawdown(prices: Sequence[float]) -> float:
    """
    Formula: MDD = min_t((P_t / cummax(P)_t) - 1)
    Input:   Non-empty sequence of strictly positive prices.
    Output:  Most negative drawdown decimal (e.g. -0.10 means -10%).
    """
    return min(drawdown_series(prices))


def align_common_dates(
    series_list: Iterable[ValidatedSeries],
) -> Tuple[List[str], Dict[str, List[float]]]:
    """
    Formula: Inner join on ISO trading date index across all provided series.
    Input:   Iterable of ValidatedSeries.
    Output:  (sorted_common_dates, {ticker: aligned_close_list})
    """
    items = list(series_list)
    if not items:
        raise PriceDataError("至少需要一檔標的進行日期對齊")

    date_sets = [{p.date for p in s.points} for s in items]
    common = sorted(set.intersection(*date_sets))
    if not common:
        raise PriceDataError("多檔標的之間沒有共同交易日期可對齊")

    aligned: Dict[str, List[float]] = {}
    for s in items:
        lookup = {p.date: p.close for p in s.points}
        aligned[s.ticker] = [lookup[d] for d in common]
    return common, aligned


def build_comparison_table(series_list: Sequence[ValidatedSeries]) -> List[Dict[str, object]]:
    """Build aligned summary comparison rows for all input series."""
    dates, aligned = align_common_dates(series_list)
    rows: List[Dict[str, object]] = []
    for s in series_list:
        closes = aligned[s.ticker]
        sma20 = moving_average(closes, 20)
        sma50 = moving_average(closes, 50)
        norm = normalize_base_100(closes)
        vol = annualized_volatility(closes)
        mdd = max_drawdown(closes)
        rows.append(
            {
                "ticker": s.ticker,
                "start_date": dates[0],
                "end_date": dates[-1],
                "observations": len(dates),
                "start_close": closes[0],
                "end_close": closes[-1],
                "total_return": (closes[-1] / closes[0]) - 1.0,
                "end_normalized_100": norm[-1],
                "annualized_volatility": vol,
                "max_drawdown": mdd,
                "latest_sma20": sma20[-1],
                "latest_sma50": sma50[-1],
                "currency": s.currency,
                "is_fixture": s.is_fixture,
            }
        )
    return rows
