// Finds new payments and saves them to claims.json. GitHub runs this for you about every 15 minutes.
// Run it yourself with: node scan.mjs
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import './config.js';
import './core.js';

const S = globalThis.SmallChange;
const C = globalThis.SMALL_CHANGE_CONFIG;
// Slower nodes that remember old payments. Each answers for a limited number of blocks at a time.
const ARCHIVES = [
  { node: 'https://rpc.sentio.xyz/bsc', span: 100 },
  { node: 'https://1rpc.io/bnb', span: 50 },
];
const LANES = 5;
const MINUTES = 9;
const say = async (line) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, line + '\n\n');
};

async function retry(job, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return await job();
    } catch (error) {
      if (i === tries) throw error;
      await new Promise((r) => setTimeout(r, 700 * i));
    }
  }
}

const file = new URL('claims.json', import.meta.url);
const saved = JSON.parse(await readFile(file, 'utf8'));
const problem = S.addressProblem(C.address);
if (problem) {
  await say(`Nothing to scan. ${problem}`);
  process.exit(0);
}

const found = [];
const gaps = saved.gaps ?? []; // stretches of blocks nobody has looked at yet
let last = saved.lastBlock;

// 1. New sales first. Nothing that goes wrong further down can delay them.
try {
  const top = (await retry(S.head)) - 20; // stay behind the newest blocks so nothing is recorded too early
  const reachable = top - S.SEARCH_DEPTH + 200;
  const start = last ? Math.max(last + 1, reachable) : reachable;
  for (let from = start; from <= top; from += S.SEARCH_STEP) {
    const to = Math.min(from + S.SEARCH_STEP - 1, top);
    found.push(...(await retry(() => S.search(S.SEARCH_NODE, C.address, from, to))));
    if (from === start && last && last + 1 < start) gaps.push([last + 1, start - 1]);
    last = to;
  }
} catch (error) {
  await say(`Could not finish the newest blocks: ${error.message}. The next run tries again.`);
}

// 2. Then fill the gaps left by runs that GitHub skipped, newest gap first.
async function searchOld(from, to) {
  let problem;
  for (const { node, span } of ARCHIVES) {
    try {
      const parts = [];
      for (let a = from; a <= to; a += span) parts.push(...(await retry(() => S.search(node, C.address, a, Math.min(a + span - 1, to)), 4)));
      return parts;
    } catch (error) {
      problem = error;
    }
  }
  throw problem;
}

const deadline = Date.now() + MINUTES * 60000;
const step = ARCHIVES[0].span;
try {
  while (gaps.length && Date.now() < deadline) {
    const gap = gaps.at(-1);
    const starts = Array.from({ length: LANES }, (_, i) => gap[0] + i * step).filter((b) => b <= gap[1]);
    const parts = await Promise.all(starts.map((b) => searchOld(b, Math.min(b + step - 1, gap[1]))));
    found.push(...parts.flat());
    gap[0] = Math.min(starts.at(-1) + step, gap[1] + 1);
    if (gap[0] > gap[1]) gaps.pop();
  }
} catch (error) {
  await say(`Older blocks are not finished: ${error.message}. The next run continues.`);
}

// Payments you added by hand.
const byHand = (await readFile(new URL('add-payments.txt', import.meta.url), 'utf8')).match(/^0x[0-9a-fA-F]{64}/gm) ?? [];
const known = new Map(saved.payments.map((p) => [`${p.tx}:${p.log}`, p]));
for (const tx of byHand) {
  if (saved.payments.some((p) => p.tx === tx.toLowerCase())) continue;
  const payment = await retry(() => S.readPayment(tx, C.address)).catch(() => null);
  if (payment) found.push(payment);
  else await say(`Could not add ${tx}: it is not a USDT payment to your address.`);
}

const added = [];
for (const p of found) {
  const id = `${p.tx}:${p.log}`;
  if (known.has(id) || !S.decode(BigInt(p.value), C.minDollars)) continue;
  const full = p.time ? p : await retry(() => S.withTime(p));
  known.set(id, full);
  added.push(full);
}

const payments = [...known.values()].sort((a, b) => a.block - b.block || a.log - b.log);
await writeFile(file, JSON.stringify({ lastBlock: last, gaps, payments }, null, 1) + '\n');

const { owners, repeats } = S.settle(payments, { minDollars: C.minDollars, hidden: C.hidden });
await say(`Scanned to block ${last}. ${added.length} new, ${owners.size} drawings on the wall.`);
const left = gaps.reduce((n, [a, b]) => n + b - a + 1, 0);
if (left) await say(`${left} older blocks still to check, about ${(left * 0.45 / 3600).toFixed(1)} hours of payments.`);
// Each repeat is announced once, in the run that finds it, so nobody gets refunded twice.
// A repeat can also come to light late, when an older winning payment turns up in a gap.
const isNew = (r) => [r, owners.get(r.key)].some((q) => added.some((p) => p.tx === q.tx && p.log === q.log));
for (const r of repeats.filter(isNew)) await say(`REFUND NEEDED: ${r.from} paid ${S.format(BigInt(r.value))} USDT for a drawing that was already claimed (${r.tx}).`);
const older = repeats.filter((r) => !isNew(r)).length;
if (older) await say(`${older} earlier repeat payment(s) were already reported in previous runs.`);
