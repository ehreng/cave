import fs from 'fs';
import path from 'path';

/** Match whisper.py. A ping older than this is STALE, not LIVE. */
const FRESH_MS = 25 * 60 * 1000;
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const SECRET_RE = /api[_-]?key|secret|password|token\s*=|sk-|BEGIN /i;

export type ChorusStatus = 'LIVE' | 'STALE' | 'OFFLINE' | 'EMPTY' | 'OPEN';

export type ChorusItem = {
  name: string;
  detail: string;
  status: ChorusStatus;
  meta: string;
};

export type ChorusBoard = {
  configured: boolean;
  items: ChorusItem[];
  work: ChorusItem[];
  fresh: number;
  asOf: string | null;
};

type PingFile = {
  name?: string;
  task?: string;
  up?: boolean;
  ts?: string;
};

type WorkRow = {
  id?: string;
  action?: string;
  actor?: string;
  task?: string;
  ts?: string;
};

function clean(value: string, limit = 140): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || SECRET_RE.test(text)) return 'withheld';
  return text.slice(0, limit);
}

function inside(root: string, target: string): boolean {
  const base = fs.realpathSync(root);
  const resolved = fs.realpathSync(target);
  return resolved === base || resolved.startsWith(base + path.sep);
}

function ageLabel(ts: string, now: number): string {
  const parsed = Date.parse(ts);
  if (Number.isNaN(parsed)) return 'no timestamp';
  const minutes = Math.max(0, Math.round((now - parsed) / 60000));
  if (minutes < 1) return 'ping just now';
  if (minutes === 1) return 'ping 1 min ago';
  return `ping ${minutes} min ago`;
}

function statusFor(ping: PingFile, now: number): ChorusStatus {
  const parsed = Date.parse(ping.ts ?? '');
  if (!ping.up || Number.isNaN(parsed)) return 'OFFLINE';
  if (now - parsed > FRESH_MS) return 'STALE';
  return 'LIVE';
}

function readWork(file: string): ChorusItem[] {
  if (!fs.existsSync(file)) return [];
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 1024 * 1024) return [];
  const raw = fs.readFileSync(file, 'utf8');
  const tail = raw.length > 65536 ? raw.slice(raw.length - 65536) : raw;
  const lines = tail.split('\n');
  if (raw.length > 65536) lines.shift();
  const open = new Map<string, { task: string; actor: string; taken?: string }>();
  for (const line of lines) {
    if (!line.trim()) continue;
    let row: WorkRow;
    try {
      row = JSON.parse(line) as WorkRow;
    } catch {
      continue;
    }
    const id = String(row.id ?? '');
    if (!/^[a-z0-9]{4,24}$/.test(id)) continue;
    if (row.action === 'offer') {
      open.set(id, {
        task: clean(String(row.task ?? '')),
        actor: clean(String(row.actor ?? 'unknown'), 32),
      });
    } else if (row.action === 'take' && open.has(id)) {
      const current = open.get(id);
      if (current) current.taken = clean(String(row.actor ?? ''), 32);
    } else if (row.action === 'done') {
      open.delete(id);
    }
  }
  return [...open.entries()].slice(0, 8).map(([id, item]) => ({
    name: id,
    detail: item.task || 'untitled task',
    status: 'OPEN' as const,
    meta: item.taken ? `taken by ${item.taken}` : `offered by ${item.actor}`,
  }));
}

export function readChorus(dir: string | undefined, now = Date.now()): ChorusBoard {
  const empty: ChorusBoard = {
    configured: false,
    items: [],
    work: [],
    fresh: 0,
    asOf: null,
  };
  if (!dir) return empty;
  let root: string;
  try {
    root = fs.realpathSync(dir);
    if (!fs.statSync(root).isDirectory()) return empty;
  } catch {
    return empty;
  }
  const pingsDir = path.join(root, 'pings');
  let names: string[] = [];
  try {
    if (!inside(root, pingsDir)) return empty;
    names = fs
      .readdirSync(pingsDir)
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.slice(0, -5))
      .filter((name) => NAME_RE.test(name))
      .sort();
  } catch {
    names = [];
  }
  const items: ChorusItem[] = [];
  let newest: string | null = null;
  let seenTrading = false;
  for (const name of names) {
    if (name === 'trading' || name.startsWith('trading-')) seenTrading = true;
    const file = path.join(pingsDir, `${name}.json`);
    try {
      if (!inside(pingsDir, file)) continue;
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > 4096) continue;
      const ping = JSON.parse(fs.readFileSync(file, 'utf8')) as PingFile;
      const ts = typeof ping.ts === 'string' ? ping.ts : '';
      if (ts && (newest === null || ts > newest)) newest = ts;
      items.push({
        name,
        detail: clean(typeof ping.task === 'string' ? ping.task : ''),
        status: statusFor({ ...ping, ts }, now),
        meta: ageLabel(ts, now),
      });
    } catch {
      items.push({
        name,
        detail: 'unreadable ping',
        status: 'OFFLINE',
        meta: 'no timestamp',
      });
    }
  }
  if (!seenTrading) {
    items.push({
      name: 'trading',
      detail: 'no trading bot has checked in',
      status: 'OFFLINE',
      meta: 'joins by writing its own ping',
    });
  }
  const workFile = path.join(root, 'work.jsonl');
  let work: ChorusItem[] = [];
  try {
    if (fs.existsSync(workFile) && inside(root, workFile)) work = readWork(workFile);
  } catch {
    work = [];
  }
  return {
    configured: true,
    items,
    work,
    fresh: items.filter((item) => item.status === 'LIVE').length,
    asOf: newest,
  };
}
