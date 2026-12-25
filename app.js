(() => {
  const S = globalThis.SmallChange;
  const C = globalThis.SMALL_CHANGE_CONFIG;
  const $ = (id) => document.getElementById(id);
  const problem = S.addressProblem(C.address);
  const open = !problem;
  const sizes = [...C.sizes].sort((a, b) => a.dollars - b.dollars);
  const PAGE = 240;

  const CLASSICS = [
    ['Heart', 0, ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...']],
    ['Smile', 1, ['.XXXXX.', 'XXXXXXX', 'XX.X.XX', 'XXXXXXX', 'X.XXX.X', 'XX...XX', '.XXXXX.']],
    ['Ghost', 7, ['..XXX..', '.XXXXX.', '.X.X.X.', '.XXXXX.', '.XXXXX.', '.XXXXX.', '.X.X.X.']],
    ['Invader', 2, ['..X.X..', '.XXXXX.', 'XX.X.XX', 'XXXXXXX', 'X.XXX.X', 'X.X.X.X', '..X.X..']],
    ['Cat', 4, ['X.....X', 'XX...XX', 'XXXXXXX', 'X.XXX.X', 'XXXXXXX', 'XXX.XXX', '.XXXXX.']],
    ['Star', 3, ['...X...', '...X...', 'XXXXXXX', '.XXXXX.', '..XXX..', '.XX.XX.', '.X...X.']],
    ['Mushroom', 0, ['..XXX..', '.XXXXX.', 'XX.X.XX', 'XXXXXXX', '..XXX..', '..XXX..', '..XXX..']],
    ['Fish', 6, ['.......', '..XXX.X', '.XXXXXX', 'X.XXXX.', '.XXXXXX', '..XXX.X', '.......']],
    ['Crown', 1, ['...X...', 'X..X..X', 'X.XXX.X', 'XXXXXXX', 'XXXXXXX', '.......', 'XXXXXXX']],
    ['Skull', 7, ['.XXXXX.', 'XXXXXXX', 'X..X..X', 'X..X..X', 'XXX.XXX', '.XXXXX.', '.X.X.X.']],
    ['Moon', 3, ['..XXX..', '.XX....', 'XX.....', 'XX.....', 'XX....X', '.XXXXX.', '..XXX..']],
    ['Flower', 5, ['..X.X..', '.XXXXX.', '..XXX..', '...X...', 'XX.X.XX', '.XXXXX.', '...X...']],
  ].map(([name, ink, rows]) => ({ name, ink, bits: S.fromRows(rows), key: S.toCode(S.fromRows(rows), ink).toString(36) }));

  const state = { bits: CLASSICS[0].bits, ink: CLASSICS[0].ink, size: 0, mirror: false, busy: false, message: '' };
  let wall = { owners: new Map(), repeats: [] };
  const payments = new Map();
  let loaded = false;
  let shown = PAGE;

  // ---------- helpers ----------

  const el = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids);
    return node;
  };
  const picture = ({ bits, ink }) => {
    const { ground, dot } = S.INKS[ink];
    let dots = '';
    for (let i = 0; i < 49; i++) if (S.isOn(bits, i)) dots += `<circle cx="${(i % 7) + 1.5}" cy="${Math.floor(i / 7) + 1.5}" r=".46"/>`;
    return `<svg viewBox="0 0 9 9" aria-hidden="true"><rect width="9" height="9" fill="${ground}"/><g fill="${dot}">${dots}</g></svg>`;
  };
  const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const moment = (t) => new Date(t * 1000).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' });
  const nameOf = (art) => CLASSICS.find((c) => c.bits === art.bits)?.name ?? 'Untitled';
  const cellsFor = (dollars) => sizes.filter((s) => s.dollars <= dollars).at(-1)?.cells ?? 1;
  const linkFor = (tx) => `${location.origin}${location.pathname}#tx=${tx}`;
  const store = {
    get: () => { try { return JSON.parse(localStorage.getItem('small-change') || '[]'); } catch { return []; } },
    add: (p) => { try { localStorage.setItem('small-change', JSON.stringify([...store.get().filter((q) => q.tx !== p.tx), p])); } catch { /* private window */ } },
  };
  const current = () => ({ bits: state.bits, ink: state.ink, key: S.toCode(state.bits, state.ink).toString(36) });
  const roundedUp = (value) => S.format(value + S.UNIT / 100n - 1n).slice(0, -16);
  const price = () => S.encode(state.bits, state.ink, sizes[state.size].dollars);

  async function copy(button, text) {
    const before = button.textContent;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Press Ctrl+C to copy';
      getSelection().selectAllChildren(button);
    }
    setTimeout(() => (button.textContent = before), 1300);
  }

  // ---------- studio ----------

  const cells = Array.from({ length: 49 }, (_, i) => {
    const b = el('button', { type: 'button', tabIndex: i === 24 ? 0 : -1 });
    b.dataset.i = i;
    b.setAttribute('aria-label', `Row ${Math.floor(i / 7) + 1}, column ${(i % 7) + 1}`);
    return b;
  });
  $('mat').append(...cells);

  function paint(i, on) {
    const targets = state.mirror ? [i, i - (i % 7) + 6 - (i % 7)] : [i];
    for (const t of targets) state.bits = on ? state.bits | (1n << BigInt(t)) : state.bits & ~(1n << BigInt(t));
    state.message = '';
    render();
  }

  let brush = null;
  let last;
  $('mat').addEventListener('pointerdown', (e) => {
    const cell = e.target.closest('[data-i]');
    if (!cell || state.busy || e.button) return;
    brush = !S.isOn(state.bits, +cell.dataset.i);
    last = [e.clientX, e.clientY];
    paint(+cell.dataset.i, brush);
  });
  addEventListener('pointermove', (e) => {
    if (brush === null) return;
    // A fast stroke reports only a few points, so fill in the coins between them.
    const [x, y] = last;
    const steps = Math.ceil(Math.hypot(e.clientX - x, e.clientY - y) / 12) || 1;
    for (let s = 1; s <= steps; s++) {
      const cell = document.elementFromPoint(x + ((e.clientX - x) * s) / steps, y + ((e.clientY - y) * s) / steps)?.closest?.('#mat [data-i]');
      if (cell && S.isOn(state.bits, +cell.dataset.i) !== brush) paint(+cell.dataset.i, brush);
    }
    last = [e.clientX, e.clientY];
  });
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => (brush = null));
  $('mat').addEventListener('click', (e) => {
    // detail 0 = keyboard or screen reader; the mouse was already handled on pointerdown
    const cell = e.target.closest('[data-i]');
    if (cell && e.detail === 0 && !state.busy) paint(+cell.dataset.i, !S.isOn(state.bits, +cell.dataset.i));
  });
  $('mat').addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const i = +e.target.dataset?.i;
    if (!step || Number.isNaN(i)) return;
    e.preventDefault();
    const to = i + step;
    if (to < 0 || to > 48 || (Math.abs(step) === 1 && Math.floor(to / 7) !== Math.floor(i / 7))) return;
    cells[i].tabIndex = -1;
    cells[to].tabIndex = 0;
    cells[to].focus();
  });

  function creature() {
    let bits;
    do {
      bits = 0n;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 4; c++) {
        if (Math.random() < 0.34 + c * 0.1) bits |= (1n << BigInt(r * 7 + c)) | (1n << BigInt(r * 7 + 6 - c));
      }
    } while (!bits || S.isBanned(bits));
    return bits;
  }
  const load = (art) => {
    if (state.busy) return;
    Object.assign(state, { bits: art.bits, ink: art.ink, message: '' });
    render();
  };
  $('surprise').onclick = () => load({ bits: creature(), ink: Math.floor(Math.random() * 8) });
  $('clear').onclick = () => load({ bits: 0n, ink: state.ink });
  $('mirror').onclick = () => {
    state.mirror = !state.mirror;
    $('mirror').setAttribute('aria-pressed', state.mirror);
  };

  $('inks').append(el('div', { className: 'inkrow' }, ...S.INKS.map((ink, i) => {
    const input = el('input', { type: 'radio', name: 'ink', value: i, onchange: () => load({ bits: state.bits, ink: i }) });
    input.setAttribute('aria-label', ink.name);
    const swatch = el('span', { title: ink.name });
    swatch.style.cssText = `--g:${ink.ground};--d:${ink.dot}`;
    return el('label', {}, input, swatch);
  })));
  $('sizes').append(el('div', { className: 'sizerow' }, ...sizes.map((s, i) => {
    const input = el('input', { type: 'radio', name: 'size', value: i, onchange: () => { if (!state.busy) { state.size = i; render(); } } });
    return el('label', {}, input, el('span', {}, el('b', { textContent: s.name }), el('small', { textContent: `${s.dollars} USDT` })));
  })));

  let lastDigits = '';
  function renderAmount() {
    const text = state.bits ? S.format(price()) : `${sizes[state.size].dollars}.${'0'.repeat(18)}`;
    const [whole, cents] = text.split('.');
    const groups = [`${whole}.${cents.slice(0, 3)}`, ...cents.slice(3).match(/.{3}/g)];
    let at = 0;
    $('amount').replaceChildren(
      ...groups.map((g) => el('span', {}, ...[...g].map((c) => {
        const changed = lastDigits && lastDigits[at++] !== c;
        return el('i', { textContent: c, className: changed ? 'flip' : '' });
      }))),
      el('span', { className: 'unit', textContent: 'USDT' })
    );
    lastDigits = groups.join('');
  }

  function render() {
    const ink = S.INKS[state.ink];
    $('studio').style.setProperty('--ground', ink.ground);
    $('studio').style.setProperty('--dot', ink.dot);
    cells.forEach((c, i) => c.setAttribute('aria-pressed', S.isOn(state.bits, i)));
    $('inks').querySelectorAll('input')[state.ink].checked = true;
    $('sizes').querySelectorAll('input')[state.size].checked = true;
    renderAmount();

    const owner = wall.owners.get(current().key);
    const blocked = S.isBanned(state.bits);
    const ready = open && loaded && state.bits && !owner && !blocked;
    $('status').textContent = state.message
      || (!state.bits ? 'Place some coins on the mat to start.'
        : blocked ? 'This drawing is not allowed on the wall.'
        : owner ? `Claimed on ${day(owner.time)} by ${short(owner.from)}. Move one coin or change the ink to make it yours.`
        : !open ? 'This drawing is unclaimed.'
        : !loaded ? 'Checking the wall…'
        : 'Nobody has claimed this one.');
    const wallet = !!findWallet();
    $('pay').disabled = state.busy || !ready;
    $('pay').textContent = state.busy ? 'Waiting for your wallet…' : !open ? 'Not open yet' : owner ? 'Already claimed' : !state.bits ? 'Draw something first' : `Claim for ${roundedUp(price())} USDT`;
    $('paynote').replaceChildren(...(open && !wallet ? walletHelp() : []));
    $('byhand').hidden = !ready || state.busy;
    if (ready) {
      $('copyamount').textContent = S.format(price());
      $('copyaddress').textContent = C.address;
    }
  }

  function walletHelp() {
    const page = `${location.origin}${location.pathname}?d=${current().key}`;
    if (!/Android|iPhone|iPad/i.test(navigator.userAgent)) return ['You need a crypto wallet in this browser, such as MetaMask, with USDT on BNB Smart Chain.'];
    return ['Open this page inside your wallet app: ',
      el('a', { href: `https://metamask.app.link/dapp/${page.replace(/^https?:\/\//, '')}`, textContent: 'MetaMask' }), ' or ',
      el('a', { href: `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(page)}`, textContent: 'Trust Wallet' }), '.'];
  }
  $('copyamount').onclick = (e) => copy(e.currentTarget, S.format(price()));
  $('copyaddress').onclick = (e) => copy(e.currentTarget, C.address);

  // ---------- paying ----------

  // Most wallets appear as window.ethereum. Binance's app may use its own name, and newer ones announce themselves.
  const announced = [];
  const findWallet = () => window.ethereum ?? window.binancew3w?.ethereum ?? announced[0];
  addEventListener('eip6963:announceProvider', (e) => {
    announced.push(e.detail.provider);
    if (!state.busy) render();
  });

  const tell = (message) => { state.message = message; render(); };
  const stop = (message) => { throw Object.assign(new Error(message), { friendly: true }); };

  async function pay() {
    const wallet = findWallet();
    if (!wallet) {
      $('byhand').open = true;
      return;
    }
    const value = price();
    const key = current().key;
    state.busy = true;
    tell('Approve the connection in your wallet.');
    let tx;
    try {
      const [from] = await wallet.request({ method: 'eth_requestAccounts' });
      if ((await wallet.request({ method: 'eth_chainId' })) !== '0x38') {
        tell('Switch to BNB Smart Chain in your wallet.');
        try {
          await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x38' }] });
        } catch (error) {
          if (error.code !== 4902) throw error;
          await wallet.request({ method: 'wallet_addEthereumChain', params: [{
            chainId: '0x38', chainName: 'BNB Smart Chain', rpcUrls: [S.TX_NODES[0]],
            nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 }, blockExplorerUrls: ['https://bscscan.com'],
          }] });
        }
        if ((await wallet.request({ method: 'eth_chainId' })) !== '0x38') stop('Your wallet is not on BNB Smart Chain, so nothing was sent.');
      }
      tell('Checking your balance and the wall…');
      const [usdt, bnb] = await Promise.all([
        S.ask(S.TX_NODES, 'eth_call', [{ to: S.USDT, data: '0x70a08231' + S.pad(from) }, 'latest']),
        S.ask(S.TX_NODES, 'eth_getBalance', [from, 'latest']),
        refresh(true),
      ]);
      if (wall.owners.has(key)) stop('Someone claimed this drawing a moment ago. Nothing was sent.');
      if (BigInt(usdt) < value) stop(`This wallet has ${S.format(BigInt(usdt)).slice(0, -16)} USDT on BNB Smart Chain, which is not enough.`);
      if (BigInt(bnb) === 0n) stop('This wallet needs a few cents of BNB for the network fee.');
      tell('Confirm the payment in your wallet. Do not change the amount.');
      tx = await wallet.request({ method: 'eth_sendTransaction', params: [{ from, to: S.USDT, value: '0x0', data: S.transferData(C.address, value) }] });
      tell('Sent. Waiting for the blockchain to confirm it…');
      await confirm(tx);
      state.message = '';
    } catch (error) {
      state.message = error.friendly ? error.message
        : tx ? `Payment sent, but not confirmed yet. Keep this link: ${linkFor(tx)}`
        : error.code === 4001 ? 'You cancelled. Nothing was sent.'
        : 'Your wallet or the network did not answer. Nothing was sent. Try again.';
    }
    state.busy = false;
    render();
  }
  $('pay').onclick = pay;

  async function confirm(tx) {
    for (let i = 0; i < 40; i++) {
      const payment = await S.readPayment(tx, C.address).catch(() => null);
      if (payment === false) stop('The payment failed on the blockchain. Check your wallet.');
      if (payment) {
        store.add(payment);
        merge([payment]);
        showCard(payment, true);
        return;
      }
      await new Promise((r) => setTimeout(r, 2500));
    }
    throw new Error('timeout');
  }

  // ---------- wall ----------

  function merge(more) {
    for (const p of more) payments.set(`${p.tx}:${p.log}`, p);
    wall = S.settle([...payments.values()], { minDollars: C.minDollars, hidden: C.hidden });
    renderWall();
    render();
  }

  function renderWall() {
    const list = [...wall.owners.values()].filter((o) => !o.hidden).sort((a, b) => b.block - a.block || b.log - a.log);
    $('count').textContent = list.length ? `${list.length} ${list.length === 1 ? 'drawing' : 'drawings'}, newest first` : '';
    $('tiles').replaceChildren(...list.slice(0, shown).map((o) => {
      const cells = cellsFor(o.dollars);
      const tile = el('button', { type: 'button', className: 'tile', innerHTML: picture(o), onclick: () => showCard(o) });
      tile.style.gridArea = `span ${cells} / span ${cells}`;
      tile.setAttribute('aria-label', `${nameOf(o)}, ${S.INKS[o.ink].name}, claimed ${day(o.time)}`);
      return tile;
    }));
    if (!list.length) $('tiles').append(el('div', { className: 'empty' }, el('b', { textContent: 'The wall is empty.' }), 'The first drawing on it stays the first one for good.'));
    $('more').hidden = list.length <= shown;
    $('classics').replaceChildren(...CLASSICS.map((c) => {
      const owner = wall.owners.get(c.key);
      return el('button', {
        type: 'button', className: 'classic', innerHTML: picture(c),
        onclick: () => { if (owner && !owner.hidden) return showCard(owner); load(c); $('studio').scrollIntoView(); },
      }, el('b', { textContent: c.name }), el('span', { textContent: owner ? `Claimed ${day(owner.time)}` : 'Unclaimed' }));
    }));
  }
  $('more').onclick = () => { shown += PAGE; renderWall(); };

  // The saved list covers old payments. The live search covers the last hour.
  async function refresh(strict = false) {
    const [saved, live] = await Promise.allSettled([
      fetch('claims.json', { cache: 'no-cache' }).then((r) => r.json()),
      open ? S.searchRecent(C.address) : { payments: [] },
    ]);
    if (strict && live.status === 'rejected') stop('Could not check the wall just now, so nothing was sent. Try again in a minute.');
    const known = new Set((saved.value?.payments ?? []).map((p) => p.tx));
    const fresh = (live.value?.payments ?? []).filter((p) => !known.has(p.tx) && S.decode(BigInt(p.value), C.minDollars));
    const timed = await Promise.all(fresh.map((p) => S.withTime(p).catch(() => ({ ...p, time: Date.now() / 1000 }))));
    // If neither source answered, keep the pay button closed instead of risking a double claim.
    loaded = loaded || (saved.status === 'fulfilled' && live.status === 'fulfilled');
    const failed = 'Could not load the wall. Trying again in a minute.';
    if (!loaded) state.message = failed;
    else if (state.message === failed) state.message = '';
    merge([...(saved.value?.payments ?? []), ...timed, ...store.get()]);
  }

  // ---------- one drawing ----------

  async function poster(art) {
    const { ground, dot } = S.INKS[art.ink];
    await document.fonts.ready;
    const canvas = el('canvas', { width: 1080, height: 1350 });
    const g = canvas.getContext('2d');
    g.fillStyle = ground;
    g.fillRect(0, 0, 1080, 1350);
    g.fillStyle = dot;
    for (let i = 0; i < 49; i++) if (S.isOn(art.bits, i)) {
      g.beginPath();
      g.arc(150 + (i % 7) * 130, 160 + Math.floor(i / 7) * 130, 60, 0, 7);
      g.fill();
    }
    g.font = '700 46px "Martian Mono", monospace';
    g.fillText(S.format(BigInt(art.value)), 90, 1130, 900);
    g.font = '500 32px Onest, sans-serif';
    g.fillText(`This payment is a drawing. ${short(art.from)}, ${day(art.time)}`, 90, 1190, 900);
    g.font = '400 44px "Bagel Fat One", sans-serif';
    g.fillText('Small Change', 90, 1272);
    g.font = '500 28px Onest, sans-serif';
    g.textAlign = 'right';
    g.fillText(location.host + location.pathname.replace(/\/(index\.html)?$/, ''), 990, 1272, 560);
    return new Promise((r) => canvas.toBlob(r, 'image/png'));
  }

  function showCard(payment, mine = false) {
    const art = { ...payment, ...S.decode(BigInt(payment.value), C.minDollars) };
    const owner = wall.owners.get(art.key);
    const first = !owner || owner.tx === art.tx;
    const link = linkFor(art.tx);
    $('cardart').innerHTML = picture(art);
    $('cardtitle').textContent = !first ? 'Someone paid for this first' : mine ? 'It is on the wall' : nameOf(art);
    $('carddigits').textContent = `${S.format(BigInt(art.value))} USDT`;
    $('cardfacts').replaceChildren(...[
      ['Drawn by', short(art.from)], ['When', moment(art.time)], ['Ink', S.INKS[art.ink].name], ['Block', art.block.toLocaleString('en')],
      ...(first ? [] : [['Refund', C.contact ? `Contact ${C.contact}` : 'You will get your payment back.']]),
    ].flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })]));
    $('cardactions').replaceChildren(
      el('button', { type: 'button', textContent: 'Copy link', onclick: (e) => copy(e.currentTarget, link) }),
      el('button', { type: 'button', textContent: 'Save picture', onclick: async () => {
        const url = URL.createObjectURL(await poster(art));
        el('a', { href: url, download: `small-change-${art.key}.png` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } }),
      el('a', { href: `https://bscscan.com/tx/${art.tx}`, target: '_blank', rel: 'noopener', textContent: 'See the payment' })
    );
    if (!$('card').open) $('card').showModal();
  }
  $('cardclose').onclick = () => $('card').close();
  $('card').onclick = (e) => { if (e.target === $('card')) $('card').close(); };
  $('card').addEventListener('close', () => { if (location.hash.startsWith('#tx=')) history.replaceState(null, '', location.pathname); });

  async function openLink() {
    const tx = location.hash.match(/^#tx=(0x[0-9a-fA-F]{64})$/)?.[1]?.toLowerCase();
    if (!tx || !open) return;
    const known = [...payments.values()].find((p) => p.tx === tx) ?? (await S.readPayment(tx, C.address).catch(() => null));
    const art = known && S.decode(BigInt(known.value), C.minDollars);
    if (!art) return;
    merge([known]);
    if (!wall.owners.get(art.key)?.hidden) showCard(known);
  }
  addEventListener('hashchange', openLink);

  // ---------- reader ----------

  $('reader').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('readerinput').value.trim();
    const out = $('readerresult');
    let value = S.parse(text);
    if (/^0x[0-9a-fA-F]{64}$/.test(text)) {
      out.textContent = 'Reading the blockchain…';
      const receipt = await S.ask(S.TX_NODES, 'eth_getTransactionReceipt', [text]).catch(() => null);
      const log = receipt?.logs.find((l) => l.address.toLowerCase() === S.USDT && l.topics.length === 3);
      if (!log) return void (out.textContent = 'No USDT payment found for that id on BNB Smart Chain.');
      value = BigInt(log.data);
    }
    if (value === null) return void (out.textContent = 'Paste a full amount such as the one above, or an id that starts with 0x.');
    const art = S.decode(value);
    if (!art) return void (out.textContent = 'Just an ordinary amount. There is no drawing in it.');
    if (S.isBanned(art.bits)) return void (out.textContent = 'This drawing is not allowed on the wall.');
    out.innerHTML = picture(art);
    out.append(el('span', { textContent: `${nameOf(art)} in ${S.INKS[art.ink].name}. It was in the digits the whole time.` }));
  };

  // ---------- start ----------

  if (!open) {
    $('notice').hidden = false;
    $('notice').textContent = C.address ? `Payments are off. ${problem}` : 'Payments are not open yet. You can draw, and see what your drawing looks like as money.';
  }
  if (C.contact) $('contact').textContent = `Questions or refunds: ${C.contact}`;
  $('readerinput').placeholder = S.format(S.encode(CLASSICS[1].bits, CLASSICS[1].ink, sizes[0].dollars));
  const draft = S.fromKey(new URLSearchParams(location.search).get('d') ?? '');
  if (draft) Object.assign(state, { bits: draft.bits, ink: draft.ink });
  render();
  dispatchEvent(new Event('eip6963:requestProvider'));
  renderWall();
  refresh().then(openLink);
  setInterval(() => { if (!document.hidden && !state.busy) refresh().catch(() => {}); }, 60000);
})();
