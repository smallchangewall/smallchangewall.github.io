// Small Change: the shared engine. Used by the website and by scan.mjs.
//
// How a drawing becomes money:
//   A drawing is 7x7 pixels (49 bits) plus one of 8 inks (3 bits) = 52 bits.
//   code  = ink * 2^49 + pixels
//   cents = code * 19 + (code mod 19)      <- the last part catches typing mistakes
//   USDT on BNB Smart Chain has 18 decimals, so `cents` always fits below 0.086 USDT.
//   The whole dollars in front only set how large the drawing appears on the wall.
(function (root) {
  const USDT = '0x55d398326f99059ff775485246999027b3197955';
  const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const UNIT = 10n ** 18n;
  const CHECK = 19n;
  const PIXELS = 49n;
  const PIXEL_MASK = (1n << PIXELS) - 1n;
  const CODES = 1n << 52n;

  // Binance's own nodes answer for any past payment, but only by transaction id.
  const TX_NODES = [
    'https://bsc-dataseed.bnbchain.org',
    'https://bsc-dataseed1.defibit.io',
    'https://bsc-dataseed1.ninicoin.io',
  ];
  // This node can search by receiving address, but only over roughly the last hour.
  const SEARCH_NODE = 'https://bsc-rpc.publicnode.com';
  const SEARCH_DEPTH = 8000;
  const SEARCH_STEP = 4000;

  const INKS = [
    { name: 'Cherry', ground: '#C41C35', dot: '#FFE9E3' },
    { name: 'Marigold', ground: '#F7AE0B', dot: '#3A1D00' },
    { name: 'Leaf', ground: '#0A6E44', dot: '#DDF9BC' },
    { name: 'Cobalt', ground: '#2340E0', dot: '#E3ECFF' },
    { name: 'Grape', ground: '#5B2A86', dot: '#FFD0F2' },
    { name: 'Bubblegum', ground: '#FF94C3', dot: '#560A2C' },
    { name: 'Sky', ground: '#8AD3F2', dot: '#0A2F55' },
    { name: 'Soot', ground: '#17181C', dot: '#F1F2F6' },
  ];

  // ---------- drawings ----------

  const fromRows = (rows) =>
    rows.join('').split('').reduce((bits, c, i) => (c === 'X' ? bits | (1n << BigInt(i)) : bits), 0n);
  const isOn = (bits, i) => ((bits >> BigInt(i)) & 1n) === 1n;

  function trimmed(bits) {
    const on = [];
    for (let i = 0; i < 49; i++) if (isOn(bits, i)) on.push([Math.floor(i / 7), i % 7]);
    if (!on.length) return '';
    const top = Math.min(...on.map((p) => p[0]));
    const left = Math.min(...on.map((p) => p[1]));
    return on.map(([r, c]) => `${r - top}${c - left}`).join(' ');
  }

  // Swastikas fit in 7x7, so they are refused in every position, mirrored or inverted.
  const hate = [
    ['X.XXX', 'X.X..', 'XXXXX', '..X.X', 'XXX.X'],
    ['X..XXXX', 'X..X...', 'X..X...', 'XXXXXXX', '...X..X', '...X..X', 'XXXX..X'],
  ].flatMap((rows) => [rows, rows.map((r) => [...r].reverse().join(''))]);
  const BANNED = new Set(
    hate.map((rows) => trimmed(fromRows([...rows.map((r) => r.padEnd(7, '.')), ...Array(7 - rows.length).fill('.......')])))
  );
  const isBanned = (bits) => BANNED.has(trimmed(bits)) || BANNED.has(trimmed(~bits & PIXEL_MASK));

  // ---------- drawing <-> amount ----------

  const toCode = (bits, ink) => (BigInt(ink) << PIXELS) | bits;
  const encode = (bits, ink, dollars) => {
    const code = toCode(bits, ink);
    return BigInt(dollars) * UNIT + code * CHECK + (code % CHECK);
  };

  function decode(value, minDollars = 0) {
    const dollars = value / UNIT;
    const cents = value % UNIT;
    const code = cents / CHECK;
    const bits = code & PIXEL_MASK;
    if (code >= CODES || code % CHECK !== cents % CHECK || bits === 0n) return null;
    if (dollars < BigInt(minDollars)) return null;
    return { bits, ink: Number(code >> PIXELS), dollars: Number(dollars), key: code.toString(36) };
  }

  const fromKey = (key) => {
    if (!/^[0-9a-z]{1,11}$/.test(key)) return null;
    const code = [...key].reduce((n, c) => n * 36n + BigInt(parseInt(c, 36)), 0n);
    const bits = code & PIXEL_MASK;
    return code < CODES && bits ? { bits, ink: Number(code >> PIXELS), key } : null;
  };

  const format = (value) => `${value / UNIT}.${(value % UNIT).toString().padStart(18, '0')}`;
  const parse = (text) => {
    const m = text.replace(/\s|USDT/gi, '').replace(',', '.').match(/^(\d{1,9})\.(\d{1,18})$/);
    return m ? BigInt(m[1]) * UNIT + BigInt(m[2].padEnd(18, '0')) : null;
  };

  // ---------- addresses ----------

  function keccak256(text) {
    const M = (1n << 64n) - 1n;
    const rot = (x, n) => (n ? ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M : x);
    const s = Array(25).fill(0n);
    const block = new Uint8Array(136);
    const bytes = new TextEncoder().encode(text); // only ever used for 40-character addresses
    block.set(bytes);
    block[bytes.length] = 1;
    block[135] |= 128;
    for (let i = 0; i < 17; i++) for (let b = 7; b >= 0; b--) s[i] = (s[i] << 8n) | BigInt(block[i * 8 + b]);
    let lfsr = 1;
    for (let round = 0; round < 24; round++) {
      const c = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      for (let x = 0; x < 5; x++) {
        const d = c[(x + 4) % 5] ^ rot(c[(x + 1) % 5], 1);
        for (let y = 0; y < 25; y += 5) s[x + y] ^= d;
      }
      let [x, y, cur] = [1, 0, s[1]];
      for (let t = 0; t < 24; t++) {
        [x, y] = [y, (2 * x + 3 * y) % 5];
        const next = s[x + 5 * y];
        s[x + 5 * y] = rot(cur, (((t + 1) * (t + 2)) / 2) % 64);
        cur = next;
      }
      for (let r = 0; r < 25; r += 5) {
        const row = s.slice(r, r + 5);
        for (let i = 0; i < 5; i++) s[r + i] = row[i] ^ (~row[(i + 1) % 5] & M & row[(i + 2) % 5]);
      }
      for (let j = 0; j < 7; j++) {
        if (lfsr & 1) s[0] ^= 1n << BigInt((1 << j) - 1);
        lfsr = lfsr & 128 ? ((lfsr << 1) ^ 0x171) & 255 : lfsr << 1;
      }
    }
    let hex = '';
    for (let i = 0; i < 4; i++) for (let b = 0; b < 8; b++) hex += ((s[i] >> BigInt(8 * b)) & 255n).toString(16).padStart(2, '0');
    return hex;
  }

  // Returns '' when the address is usable, otherwise the reason it is not.
  function addressProblem(address) {
    if (!address) return 'No receiving address yet.';
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return 'The address must be 0x followed by 40 letters and digits.';
    const low = address.slice(2).toLowerCase();
    if (/^0+$/.test(low) || '0x' + low === USDT) return 'That address would destroy the money sent to it.';
    if (address.slice(2) !== low && address.slice(2) !== address.slice(2).toUpperCase()) {
      const hash = keccak256(low);
      const good = [...low].map((c, i) => (parseInt(hash[i], 16) > 7 ? c.toUpperCase() : c)).join('');
      if (good !== address.slice(2)) return 'The address has a typing mistake. Copy it again.';
    }
    return '';
  }

  const pad = (hex) => hex.replace(/^0x/, '').toLowerCase().padStart(64, '0');
  const transferData = (to, value) => '0xa9059cbb' + pad(to) + pad(value.toString(16));

  // ---------- blockchain ----------

  async function ask(nodes, method, params, timeout = 12000) {
    let last;
    for (const node of [].concat(nodes)) {
      try {
        const res = await fetch(node, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(timeout),
        });
        const data = await res.json();
        if (data.error) throw new Error(data.error.message);
        return data.result;
      } catch (error) {
        last = error;
      }
    }
    throw last;
  }

  const hex = (n) => '0x' + n.toString(16);
  const head = async () => parseInt(await ask([SEARCH_NODE, ...TX_NODES], 'eth_blockNumber', []), 16);

  const fromLog = (log) => ({
    tx: log.transactionHash,
    block: parseInt(log.blockNumber, 16),
    log: parseInt(log.logIndex, 16),
    from: '0x' + log.topics[1].slice(26),
    value: BigInt(log.data).toString(),
  });

  const search = async (node, address, from, to) =>
    (
      await ask(node, 'eth_getLogs', [
        { address: USDT, topics: [TRANSFER, null, '0x' + pad(address)], fromBlock: hex(from), toBlock: hex(to) },
      ])
    ).map(fromLog);

  async function searchRecent(address) {
    const top = await head();
    const ranges = [];
    for (let from = top - SEARCH_DEPTH; from < top; from += SEARCH_STEP) ranges.push([from, Math.min(from + SEARCH_STEP - 1, top)]);
    return { top, payments: (await Promise.all(ranges.map(([a, b]) => search(SEARCH_NODE, address, a, b)))).flat() };
  }

  // Reads one payment straight from the chain. null = not confirmed yet, false = not a payment to us.
  async function readPayment(tx, address) {
    const receipt = await ask(TX_NODES, 'eth_getTransactionReceipt', [tx]);
    if (!receipt) return null;
    const log =
      receipt.status === '0x1' &&
      receipt.logs.find(
        (l) => l.address.toLowerCase() === USDT && l.topics[0] === TRANSFER && l.topics[2] === '0x' + pad(address)
      );
    return log ? withTime(fromLog(log)) : false;
  }

  async function withTime(payment) {
    const block = await ask(TX_NODES, 'eth_getBlockByNumber', [hex(payment.block), false]);
    return { ...payment, time: parseInt(block.timestamp, 16) };
  }

  // The first payment for a drawing owns it. Later ones for the same drawing are returned as `repeats`.
  function settle(payments, { minDollars, hidden = [] }) {
    const seen = new Set();
    const owners = new Map();
    const repeats = [];
    const hide = new Set(hidden.map((t) => t.toLowerCase()));
    for (const p of [...payments].sort((a, b) => a.block - b.block || a.log - b.log)) {
      const id = `${p.tx}:${p.log}`;
      const art = decode(BigInt(p.value), minDollars);
      if (seen.has(id) || !art) continue;
      seen.add(id);
      const entry = { ...p, ...art, hidden: hide.has(p.tx.toLowerCase()) || isBanned(art.bits) };
      if (owners.has(art.key)) repeats.push(entry);
      else owners.set(art.key, entry);
    }
    return { owners, repeats };
  }

  root.SmallChange = {
    USDT, TX_NODES, SEARCH_NODE, SEARCH_DEPTH, SEARCH_STEP, INKS, UNIT,
    fromRows, isOn, isBanned, toCode, encode, decode, fromKey, format, parse,
    keccak256, addressProblem, pad, transferData,
    ask, head, search, searchRecent, readPayment, withTime, settle,
  };
})(globalThis);
