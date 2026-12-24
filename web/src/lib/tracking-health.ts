import { API_BASE_URL } from '@/config/api';

/**
 * What Ansvisor staff's Tracking health page reads
 * (/dashboard/admin/tracking-health): each brand's daily run, what the
 * scraping provider used and refused, and the database's size, from
 * GET /api/internal/tracking-health (CRON_SECRET, as the other internal
 * calls; server/src/lib/health/tracking-health.js). Only after the page has
 * checked the person is staff (lib/chat/staff.ts). Server only; plain module.
 */

export type RunStatus = 'done' | 'running' | 'queued' | 'not_started' | 'failed' | 'cancelled';

export interface TrackingRun {
  brandId: string;
  brandName: string;
  zone: string;
  dueAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  status: RunStatus;
  late: boolean;
  failedReason: string | null;
  planned: number | null;
  answered: number | null;
  waiting: number;
  waitingOverAnHour: number;
  missing: number;
  refused: number;
  /** Empty cells answered the same day by the retry and catch-up (00692); absent before. */
  caughtUp?: number;
  problem: boolean;
}

export interface TrackingZone {
  zone: string;
  brands: number;
  dueAt: string;
  lastFinishedAt: string | null;
  finished: boolean;
  tasks: number;
  late: boolean;
}

export interface TrackingProvider {
  today: {
    credits: number;
    refusedCredits: number;
    refusedRateLimit: number;
    refusedServer: number;
    refusedOther: number;
    firstCreditRefusalAt: string | null;
  };
  lastCreditRefusalAt: string | null;
  lastBalance: { balance: number; at: string } | null;
  averageCredits: number | null;
  creditsLeft: number | null;
  daysLeft: number | null;
}

export interface TrackingRuns {
  rows: TrackingRun[];
  summary: {
    counts: {
      due: number;
      done: number;
      running: number;
      notStarted: number;
      failed: number;
      late: number;
    };
    tasks: {
      planned: number;
      answered: number;
      waiting: number;
      waitingOverAnHour: number;
      missing: number;
      /** Answers the same-day retry and catch-up brought in; absent from an older API. */
      caughtUp?: number;
    };
    zones: TrackingZone[];
  };
}

interface TableSize {
  bytes: number;
  rows?: number;
  growth: number | null;
}

export interface TrackingDatabase {
  diskBytes: number;
  share: number | null;
  since: string | null;
  tables: { results: TableSize; citations: TableSize; other: TableSize };
  database: { bytes: number; growth: number | null };
  weeksToFull: number | null;
}

export interface TrackingAlertSettings {
  balance_after_top_up: number | null;
  topped_up_at: string | null;
  warn_days: number;
  disk_limit_gb: number;
  /** Who the alerts e-mail (00636); empty: the API server's list. */
  alert_recipients?: string[];
}

type Part<T> = T | { error: string } | null;

export interface TrackingHealth {
  generatedAt: string;
  settings: TrackingAlertSettings;
  provider: Part<TrackingProvider>;
  runs: Part<TrackingRuns>;
  database: Part<TrackingDatabase>;
  sends: Record<string, string>;
}

export const ALERT_KINDS = ['credits', 'low_credits', 'late_run', 'backlog', 'disk'] as const;

/** The limits the alerts use (server/src/lib/health/tracking-health.js). */
export const LATE_AFTER_HOURS = 4;
export const BACKLOG_LIMIT = 1_000;
export const DISK_WARN_PERCENT = 80;

/** The settings form's bounds (00632). */
export const MAX_WARN_DAYS = 60;
export const MAX_DISK_GB = 100_000;
export const MAX_BALANCE = 1_000_000_000_000;
export const MAX_RECIPIENTS = 20;

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/**
 * The alert recipients typed on the page (00636): addresses split on commas,
 * semicolons or new lines, lower-cased, each once. Null when one isn't an
 * e-mail address or there are more than MAX_RECIPIENTS.
 */
export function parseRecipients(text: string): string[] | null {
  const list = [
    ...new Set(
      text
        .split(/[,;\n]/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (list.length > MAX_RECIPIENTS || list.some((s) => s.length > 254 || !EMAIL.test(s))) {
    return null;
  }
  return list;
}

/** A part the server could read, else null. */
export function readable<T>(part: Part<T>): T | null {
  if (!part || (typeof part === 'object' && 'error' in part)) return null;
  return part as T;
}

/** Bytes as GB with one decimal (GiB, as the disk's size is given). */
export function formatGb(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** The time an instant reads in a zone, 24-hour: "03:00". */
export function clockIn(iso: string, zone: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-GB', {
      timeZone: zone,
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(iso).toISOString().slice(11, 16);
  }
}

/** How long from one instant to another: "1 h 05 min". */
export function duration(fromIso: string, toIso: string): string {
  const minutes = Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

/** How long the API has to answer: the database reads take a few seconds. */
const READ_TIMEOUT_MS = 20_000;

/** The health, or null when the API didn't answer (down, or not on this release yet). */
export async function fetchTrackingHealth(): Promise<TrackingHealth | null> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('[tracking-health] CRON_SECRET must be configured to read the health');
    return null;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/api/internal/tracking-health`, {
      headers: { Authorization: `Bearer ${secret}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('[tracking-health] the read answered', res.status);
      return null;
    }
    const body = (await res.json()) as { health?: TrackingHealth } | null;
    if (!body?.health || typeof body.health.generatedAt !== 'string') return null;
    return body.health;
  } catch (err) {
    console.error('[tracking-health] the read got no answer:', (err as Error)?.name ?? err);
    return null;
  }
}
