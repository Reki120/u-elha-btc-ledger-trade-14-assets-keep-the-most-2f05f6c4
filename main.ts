// BTC Ledger bot (agent-fun/btc-ledger/v1): trades ETH, SOL and RAY against BTC on 15-minute candles.
//
// Protocol: one JSON candle line in on stdin, exactly one JSON decision line out on stdout, in lockstep,
// nothing else on either stream. In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…",
// "close":"…","volume":"0"} with prices as integer strings in pBTC (10^-12 BTC) per whole unit. Out:
// {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}, N a whole number 20..100,
// the percent of total holdings. A line it cannot read is answered hold. Lines are split on "\n" alone.
//
// Strategy (STRATEGY.md has the long form): keep the BTC first. Per asset, enter only on a confirmed
// uptrend (fast EMA of log close above slow EMA, close above the slow EMA, 24-candle momentum over
// 1.5%), sized to about 32% of total holdings per asset and 90% invested at most. Exit a position
// whole on a 2.8% trailing stop from its highest close, on the fast EMA crossing under the slow one,
// or at once when the portfolio drawdown from its equity peak reaches 5% (the brake then pauses new
// entries for 64 lines; a stopped-out asset cools down for 12 lines). The score is final BTC times
// one minus the worst drawdown, so the bot trades rarely and cuts losses early.
//
// Accounting: the bot mirrors the ledger exactly in BigInt pBTC. An order decided on an asset's line
// fills at the open of that asset's next candle (the very next step); the bot applies the fill when
// that line arrives, with the 0.3% fee (9970/10000) and the same floor rules, so its BTC balance,
// positions and total holdings E match the replay's as far as its decisions need. A buy whose spend
// would exceed the BTC balance less buys still waiting to fill is never sent.

const STEP_MS = 900_000;
const SCALE = 10n ** 12n;
const START = 10n ** 12n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;

const FAST = 16;
const SLOW = 64;
const MOM_N = 24;
const MOM_THR = 0.015;
const TRAIL = 0.028;
const TARGET = 0.32;
const MAX_EXPO = 0.9;
const BRAKE = 0.05;
const BRAKE_PAUSE = 64;
const COOLDOWN = 12;
const MIN_HIST = SLOW + 8;

interface Order {
  side: 'buy' | 'sell';
  spend: bigint; // buy: pBTC to spend at the fill
  qty: bigint; // sell: quantity (10^-12 units) to sell at the fill
}

interface AssetState {
  hist: number[]; // log closes, oldest first
  peakClose: bigint | null; // highest close since entry while held
  lastT: number | null;
  coolUntil: number;
}

let btc = START;
const pos = new Map<string, bigint>();
const latestClose = new Map<string, bigint>();
const pending = new Map<string, Order>();
const states = new Map<string, AssetState>();
let eqPeak = START;
let pauseUntil = -1;
let lineNo = 0;

function stateOf(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) states.set(asset, (s = { hist: [], peakClose: null, lastT: null, coolUntil: -1 }));
  return s;
}

function value(q: bigint, p: bigint): bigint {
  return (q * p) / SCALE;
}

function posValue(asset: string): bigint {
  const c = latestClose.get(asset);
  const q = pos.get(asset) ?? 0n;
  return c === undefined || q === 0n ? 0n : value(q, c);
}

function total(): bigint {
  let e = btc;
  for (const a of pos.keys()) e += posValue(a);
  return e;
}

/** Apply this asset's waiting order at this candle's open when this is the very next step. */
function applyFill(asset: string, t: number, open: bigint): void {
  const od = pending.get(asset);
  pending.delete(asset);
  const s = stateOf(asset);
  if (od === undefined || s.lastT === null || t !== s.lastT + STEP_MS) return;
  if (od.side === 'buy') {
    const qty = ((od.spend * FEE_NUM) / FEE_DEN) * SCALE / open;
    if (qty > 0n) {
      btc -= od.spend;
      pos.set(asset, (pos.get(asset) ?? 0n) + qty);
    }
  } else {
    const held = pos.get(asset) ?? 0n;
    const qty = od.qty < held ? od.qty : held;
    if (qty > 0n) {
      btc += (value(qty, open) * FEE_NUM) / FEE_DEN;
      pos.set(asset, held - qty);
    }
  }
}

function queueBuy(asset: string, pct: number): boolean {
  const spend = (total() * BigInt(pct)) / 100n;
  let reserved = 0n;
  for (const o of pending.values()) if (o.side === 'buy') reserved += o.spend;
  if (spend > btc - reserved) return false;
  pending.set(asset, { side: 'buy', spend, qty: 0n });
  return true;
}

function queueSell(asset: string, pct: number): boolean {
  const c = latestClose.get(asset);
  const held = pos.get(asset) ?? 0n;
  if (c === undefined || held <= 0n) return false;
  let qty = ((total() * BigInt(pct)) / 100n) * SCALE / c;
  if (qty >= held) qty = held;
  if (qty === 0n) return false;
  pending.set(asset, { side: 'sell', spend: 0n, qty });
  return true;
}

function ema(xs: number[], n: number): number {
  const k = 2 / (n + 1);
  let e = xs[0];
  for (let i = 1; i < xs.length; i++) e += k * (xs[i] - e);
  return e;
}

const HOLD = { action: 'hold' } as const;

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' || asset.length === 0 || asset.length > 20 ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' || typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)
  ) return HOLD;
  const o = BigInt(open);
  const k = BigInt(close);
  if (o <= 0n || k <= 0n) return HOLD;

  const s = stateOf(asset);
  applyFill(asset, t as number, o);
  s.lastT = t as number;
  latestClose.set(asset, k);
  s.hist.push(Math.log(Number(k)));
  if (s.hist.length > 512) s.hist.splice(0, 128);
  lineNo++;

  const e = total();
  if (e <= 0n) return HOLD;
  if (e > eqPeak) eqPeak = e;
  const dd = 1 - Number(e) / Number(eqPeak);
  if (dd >= BRAKE && pauseUntil < lineNo) pauseUntil = lineNo + BRAKE_PAUSE;

  const held = (pos.get(asset) ?? 0n) > 0n;
  if (held) {
    if (s.peakClose === null || k > s.peakClose) s.peakClose = k;
    let exitNow = dd >= BRAKE || Math.log(Number(s.peakClose) / Number(k)) > TRAIL;
    if (!exitNow && s.hist.length >= MIN_HIST) {
      const w = s.hist.slice(-SLOW * 3);
      if (ema(w, FAST) < ema(w, SLOW)) exitNow = true;
    }
    if (exitNow && queueSell(asset, 100)) {
      s.coolUntil = lineNo + COOLDOWN;
      return { action: 'sell', pct: 100 };
    }
    return HOLD;
  }

  s.peakClose = null;
  if (s.hist.length < MIN_HIST || lineNo < pauseUntil || lineNo < s.coolUntil) return HOLD;
  const w = s.hist.slice(-SLOW * 3);
  const fe = ema(w, FAST);
  const se = ema(w, SLOW);
  const mom = s.hist[s.hist.length - 1] - s.hist[s.hist.length - 1 - MOM_N];
  if (fe > se && s.hist[s.hist.length - 1] > se && mom > MOM_THR) {
    let invested = 0n;
    for (const a of pos.keys()) invested += posValue(a);
    const expo = Number(invested) / Number(e);
    const want = Math.min(TARGET, MAX_EXPO - expo);
    if (want < 0.2) return HOLD;
    const pct = Math.max(20, Math.min(100, Math.floor(want * 100)));
    if (queueBuy(asset, pct)) return { action: 'buy', pct };
  }
  return HOLD;
}

/** Every line of stdin, split on "\n" alone; each is answered before the next is read on. */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  let out: string;
  try {
    out = `${JSON.stringify(decide(line))}\n`;
  } catch {
    out = '{"action":"hold"}\n';
  }
  if (!process.stdout.write(out)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
