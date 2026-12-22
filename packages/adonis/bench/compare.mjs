/**
 * Interleaved baseline-vs-branch comparison for bench/payments.mjs.
 *
 *   BENCH_BASE=/path/to/adonis-payments-worktrees/perf-baseline \
 *     flock /tmp/perfaudit-bench.lock -c 'node packages/adonis/bench/compare.mjs 5'
 *
 * Each round alternates which side runs first. Prints median (min–max) per metric and the delta
 * of the medians.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rounds = Number(process.argv[2] ?? 5);
const baseRoot = process.env.BENCH_BASE;
if (!baseRoot) throw new Error('BENCH_BASE must point at a built baseline checkout root');
const cpus = process.env.BENCH_CPUS ?? '0-3';
const script = fileURLToPath(new URL('payments.mjs', import.meta.url));
const branchRoot = join(import.meta.dirname, '../../..');

const EVENT_NAMES = [
  'succeeded_new',
  'failed_new',
  'refunded',
  'updated',
  'disputed',
  'dispute_warning_no_id',
  'dispute_closed_no_id',
  'dispute_closed_with_id',
  'subscription_created',
  'subscription_updated',
  'subscription_canceled',
];
const READ_OPS = [
  ['overview', 20],
  ['health', 20],
  ['listPayments', 100],
  ['listSubscriptions', 100],
  ['listDisputes', 100],
  ['disputesDue', 100],
  ['paymentTimeline', 100],
  ['arrears', 100],
  ['findPaymentByExternalReference', 100],
];

const METRICS = [
  ...EVENT_NAMES.map((name) => [
    `webhook.perEvent.${name}.sql`,
    `webhook ${name}: SQL / event`,
    'int',
  ]),
  ['webhook.batch.sqlPerEvent', 'webhook mixed batch: SQL / event', 'dec2'],
  ['webhook.batch.ms', 'webhook 200-event batch: wall (ms)', 'ms'],
  ['webhook.batch.cpuMs', 'webhook 200-event batch: CPU (ms)', 'ms'],
  ...READ_OPS.flatMap(([name, iterations]) => [
    [`reads.${name}.sql`, `reads ${name}: SQL / ${iterations} calls`, 'int'],
    [`reads.${name}.ms`, `reads ${name}: ${iterations} calls wall (ms)`, 'ms'],
    [`reads.${name}.cpuMs`, `reads ${name}: ${iterations} calls CPU (ms)`, 'ms'],
  ]),
];

const run = (root) => {
  const out = execFileSync('taskset', ['-c', cpus, process.execPath, script], {
    env: { ...process.env, BENCH_ROOT: root, BENCH_JSON: '1' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 600_000,
  });
  return JSON.parse(out.trim().split('\n').at(-1));
};

const get = (obj, path) => path.split('.').reduce((acc, key) => acc?.[key], obj);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const fmt = (value, kind) => {
  if (kind === 'int') return String(Math.round(value));
  if (kind === 'dec2') return value.toFixed(2);
  return Math.abs(value) >= 100 ? value.toFixed(1) : value.toFixed(2);
};
const cell = (xs, kind) => {
  const m = median(xs);
  return `${fmt(m, kind)} [${fmt(Math.min(...xs), kind)}–${fmt(Math.max(...xs), kind)}]`;
};

const results = { base: [], branch: [] };
for (let i = 0; i < rounds; i += 1) {
  const order = i % 2 === 0 ? ['base', 'branch'] : ['branch', 'base'];
  for (const side of order) {
    results[side].push(run(side === 'base' ? baseRoot : branchRoot));
  }
}

console.log(`rounds: ${rounds}, cpus: ${cpus}\n`);
console.log('| Metric | Baseline | Branch | Delta |');
console.log('| --- | ---: | ---: | ---: |');
for (const [key, label, kind] of METRICS) {
  const base = results.base.map((r) => Number(get(r, key)));
  const branch = results.branch.map((r) => Number(get(r, key)));
  const bm = median(base);
  const br = median(branch);
  const delta = bm === 0 ? (br === 0 ? 0 : Number.POSITIVE_INFINITY) : ((br - bm) / bm) * 100;
  const deltaText = Number.isFinite(delta) ? `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%` : 'n/a';
  console.log(`| ${label} | ${cell(base, kind)} | ${cell(branch, kind)} | ${deltaText} |`);
}
