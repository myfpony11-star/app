export type SupportedPeriod = '3mo' | '6mo' | '1y' | '2y' | '5y';
export type DataMode = 'fixture' | 'live' | 'synthetic';
export type ActiveTab = 'charts' | 'table' | 'tests' | 'docs';

export interface PricePoint {
  date: string; // ISO YYYY-MM-DD
  close: number;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  volume?: number | null;
}

export interface TickerSeries {
  ticker: string;
  name: string;
  period: SupportedPeriod;
  currency: string;
  source: string;
  isFixture: boolean;
  adjusted: boolean;
  points: PricePoint[];
  droppedNullCount?: number;
}

export interface TickerMeta {
  ticker: string;
  name: string;
  color: string;
  description: string;
}

export interface AlignedAnalyticsRow {
  date: string;
  [key: string]: string | number | null;
}

export interface SummaryRow {
  ticker: string;
  name: string;
  color: string;
  currency: string;
  source: string;
  isFixture: boolean;
  startDate: string;
  endDate: string;
  observations: number;
  startClose: number;
  endClose: number;
  totalReturn: number;
  endNormalized100: number;
  annualizedVolatility: number | null;
  maxDrawdown: number;
  maxDrawdownPeakDate: string;
  maxDrawdownTroughDate: string;
  latestSma20: number | null;
  latestSma50: number | null;
  smaSignalLabel: string;
}

export interface TestCaseResult {
  id: string;
  name: string;
  description: string;
  passed: boolean;
  expected: string;
  actual: string;
  durationMs: number;
}

export interface PythonTestRunResponse {
  ok: boolean;
  exitCode: number | null;
  durationMs: number;
  command: string;
  stdout: string;
  stderr: string;
  executedAt: string;
  parsedTests: { name: string; status: 'ok' | 'fail' | 'error' | 'skip' }[];
}

export interface LabArtifact {
  id: string;
  path: string;
  title: string;
  language: string;
  sizeBytes: number;
  content: string;
}

export const DEFAULT_TICKER_META: Record<string, TickerMeta> = {
  '2330.TW': {
    ticker: '2330.TW',
    name: '台積電',
    color: '#1D4ED8',
    description: '半導體晶圓代工龍頭',
  },
  '2317.TW': {
    ticker: '2317.TW',
    name: '鴻海',
    color: '#B45309',
    description: '電子代工與 AI 伺服器製造',
  },
  '0050.TW': {
    ticker: '0050.TW',
    name: '元大台灣50',
    color: '#047857',
    description: '追蹤台灣市值前 50 大 ETF',
  },
};

export const EXTRA_COLORS = ['#7C3AED', '#0E7490', '#BE123C', '#4338CA', '#A16207'];

export const PERIOD_OPTIONS: { value: SupportedPeriod; label: string; tradingDays: number }[] = [
  { value: '3mo', label: '3M', tradingDays: 63 },
  { value: '6mo', label: '6M', tradingDays: 126 },
  { value: '1y', label: '1Y', tradingDays: 252 },
  { value: '2y', label: '2Y', tradingDays: 520 },
  { value: '5y', label: '5Y', tradingDays: 1260 },
];
