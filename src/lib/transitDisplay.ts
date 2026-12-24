export interface TransitDisplayInput {
  line: string;
  dest: string;
  platform?: string;
  agency?: string;
  isTrain?: boolean;
}

export interface TransitDisplayParts {
  leftLabel: string;
  carrier: string;
  dest: string;
  isTrain: boolean;
}

const AGENCY_DISPLAY_MAP: Record<string, string> = {
  SKMT: 'SKM',
  LKA: 'ŁKA',
  KS: 'KŚ',
};

const IC_BRAND_LINES = new Set(['TLK', 'EIP', 'EIC', 'EC', 'EN', 'IC']);

export function formatLedLine(line: string): string {
  const s = (line || '').trim();
  const low = s.toLowerCase();
  if (low === 'kd sprinter') return 'KDS';
  if (low === 'polregio') return 'REG';
  if (s.length <= 4) return s;
  if (s.includes(' ')) {
    const abbr = s
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .join('')
      .slice(0, 4);
    if (abbr.length >= 2) return abbr.toUpperCase();
  }
  return s.slice(0, 4);
}

export function formatPlatformBadge(platform?: string): string {
  const clean = (platform ?? '').replace(/\s+/g, '').trim().toUpperCase();
  if (!clean) return 'P-';
  return `P${clean.slice(0, 3)}`;
}

export function formatTrainCarrier(agency?: string, line?: string): string {
  const lineUp = (line ?? '').trim().toUpperCase();
  const agencyUp = (agency ?? '').trim().toUpperCase();

  if (agencyUp === 'IC' && IC_BRAND_LINES.has(lineUp)) {
    return lineUp;
  }
  if (agencyUp) {
    return AGENCY_DISPLAY_MAP[agencyUp] ?? agencyUp.slice(0, 4);
  }
  return formatLedLine(line ?? '').toUpperCase();
}

export function getTransitDisplayParts(dep: TransitDisplayInput): TransitDisplayParts {
  const hasPlatform = Boolean((dep.platform ?? '').trim());
  const isTrain = Boolean(dep.isTrain || hasPlatform || (dep.agency ?? '').trim());
  const dest = (dep.dest || '').trim();

  if (!isTrain) {
    return {
      leftLabel: formatLedLine(dep.line),
      carrier: '',
      dest,
      isTrain: false,
    };
  }

  return {
    leftLabel: formatPlatformBadge(dep.platform),
    carrier: formatTrainCarrier(dep.agency, dep.line),
    dest,
    isTrain: true,
  };
}
