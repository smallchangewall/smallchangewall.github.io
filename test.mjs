// Run with: node test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import './core.js';
import './config.js';
const S = globalThis.SmallChange;
const rand49 = () => (BigInt(Math.floor(Math.random() * 2 ** 25)) << 24n) | BigInt(Math.floor(Math.random() * 2 ** 24));

test('20,000 random drawings survive the trip through an amount', () => {
  for (let i = 0; i < 20000; i++) {
    const bits = rand49() || 1n, ink = i % 8, dollars = [2, 10, 50][i % 3];
    const value = S.encode(bits, ink, dollars);
    const text = S.format(value);
    assert.equal(S.parse(text), value);
    const back = S.decode(value, 2);
    assert.deepEqual([back.bits, back.ink, back.dollars], [bits, ink, dollars]);
    assert.equal(S.fromKey(back.key).bits, bits);
    assert.ok(value % S.UNIT < 86n * 10n ** 15n, 'drawing costs under 9 cents');
  }
});

test('ordinary payments are not mistaken for drawings', () => {
  for (const t of ['2.0', '2.5', '10.00', '25.123456', '2.01', '50.99']) assert.equal(S.decode(S.parse(t), 2), null, t);
  assert.equal(S.decode(S.encode(5n, 0, 1), 2), null, 'underpaid');
});

test('amounts rounded by an exchange are caught', () => {
  let slipped = 0;
  for (let i = 0; i < 5000; i++) {
    const v = S.encode(rand49() || 1n, i % 8, 2);
    if (S.decode(v - (v % 10n ** 10n), 2)) slipped++;
  }
  assert.ok(slipped / 5000 < 0.08, `slipped ${slipped}`);
});

test('address checks', () => {
  assert.equal(S.keccak256(''), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(S.addressProblem('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'), '');
  assert.equal(S.addressProblem('0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359'), '');
  assert.equal(S.addressProblem('0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed'), '');
  for (const bad of ['', 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8', '0x5AAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', '0x' + '0'.repeat(40), S.USDT])
    assert.notEqual(S.addressProblem(bad), '', bad);
});

test('first payment wins, repeats and hidden ones are separated', () => {
  const v = S.encode(7n, 1, 2).toString(), w = S.encode(9n, 1, 10).toString();
  const { owners, repeats } = S.settle([
    { tx: '0xb', block: 9, log: 1, value: v }, { tx: '0xa', block: 8, log: 5, value: v },
    { tx: '0xa', block: 8, log: 5, value: v }, { tx: '0xc', block: 9, log: 2, value: w }, { tx: '0xd', block: 1, log: 0, value: '2000000000000000000' },
  ], { minDollars: 2, hidden: ['0xC'] });
  assert.equal(owners.size, 2);
  assert.equal(owners.get(S.decode(BigInt(v)).key).tx, '0xa');
  assert.deepEqual(repeats.map((r) => r.tx), ['0xb']);
  assert.equal(owners.get(S.decode(BigInt(w)).key).hidden, true);
});

test('hate symbols are refused anywhere on the mat', () => {
  const at = (rows, dr, dc) => S.fromRows(Array.from({ length: 7 }, (_, r) => Array.from({ length: 7 }, (_, c) => rows[r - dr]?.[c - dc] ?? '.').join('')));
  const s = ['X.XXX', 'X.X..', 'XXXXX', '..X.X', 'XXX.X'];
  for (const [r, c] of [[0, 0], [1, 1], [2, 2], [0, 2]]) {
    assert.ok(S.isBanned(at(s, r, c)));
    assert.ok(S.isBanned(at(s.map((x) => [...x].reverse().join('')), r, c)));
  }
  assert.ok(!S.isBanned(S.fromRows(['.XX.XX.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'])));
});

test('ink colours are readable', () => {
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (const { name, ground, dot } of S.INKS) {
    const [a, b] = [lum(ground), lum(dot)].sort((x, y) => y - x);
    assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${name} ${((a + 0.05) / (b + 0.05)).toFixed(2)}`);
  }
});
