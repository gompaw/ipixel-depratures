export type BoardTheme = 'led' | 'amber' | 'dark' | 'light';
export type ActiveTab = 'config' | 'html' | 'api' | 'esp32';
export type BleFormat = 'json' | 'compact' | 'text' | 'csv';

export interface CityInfo {
  id: string;
  label: string;
  source: 'zbiorkom' | 'zbiorkom+lodz';
  defaultStopId?: string;
}

export interface StopItem {
  id: string;
  name: string;
  code: string;
  lines: string[];
  lat?: number;
  lon?: number;
}

export interface DepartureItem {
  line: string;
  dest: string;
  eta: string;
  etaMin: number;
  isLive: boolean;
  delaySec: number;
  stopId: string;
  color: string;
  platform?: string;
  agency?: string;
  isTrain?: boolean;
}

export interface DeparturesResponse {
  city: string;
  cityLabel: string;
  stops: string[];
  lines: string[];
  maxMin: number;
  updatedAt: number;
  updatedIso: string;
  count: number;
  departures: DepartureItem[];
  errors: string[];
}

export interface BoardPreset {
  id: string;
  name: string;
  city: string;
  stopIds: string[];
  lines: string[];
  maxMin: number;
  limit: number;
  title: string;
  theme: BoardTheme;
  refreshSec: number;
  pageSec: number;
  rowsPerPage: number;
  scroll: boolean;
}
