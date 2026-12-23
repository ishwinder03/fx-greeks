(function () {
  'use strict';
  const { groups, list, byId, build, search } = Products;
  const { GREEKS, sample, nearest, domain, svg, niceTicks, fmt } = Charts;
  const $ = id => document.getElementById(id), main = $('main');
  const KEY = 'fx-greeks-v1';
  const defaults = () => ({ vol: 8, days: 91, S0: 1.1, rd: 4, rf: 2, range: 10, filter: 'all', compact: false, side: {}, off: {} });
  let state = defaults(), theme = null;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) { state = { ...state, ...saved.state }; theme = saved.theme; }
  } catch (e) { /* private mode or blocked storage: run without saving */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ state, theme })); } catch (e) { /* as above */ } };

  const market = () => ({ S0: state.S0, vol: state.vol / 100, T: state.days / 365, rd: state.rd / 100, rf: state.rf / 100 });
  // Typing "short rko" shows the results short without changing the saved toggles
  const typedSide = () => { const w = $('q').value.toLowerCase().match(/\b(long|short)\b/); return w ? (w[1] === 'short' ? -1 : 1) : 0; };
  const sideOf = id => typedSide() || state.side[id] || 1;
  const offset = (p, l) => { const o = state.off[p.id]; return o && o[l.key] != null ? o[l.key] : l.off; };
  const dp = () => state.S0 >= 20 ? 2 : 4;
  const spotText = S => { const c = (S / state.S0 - 1) * 100; return `${S.toFixed(dp())} (${c < -0.005 ? '−' : '+'}${Math.abs(c).toFixed(1)}%)`; };
  const tag = (p, l) => l.key[0] === 'K' ? l.key : p.levels.some(x => x.key === 'L') && p.levels.some(x => x.key === 'H') ? l.key : 'B';
  const marks = (p, built, r = state.range / 100) => p.levels.map(l => ({
    x: (built.levels[l.key] / state.S0 - 1 + r) / (2 * r), barrier: l.key[0] !== 'K', tag: tag(p, l),
  })).filter(k => k.x >= 0 && k.x <= 1);

  // ---- routing ------------------------------------------------------------
  let route = { view: 'all' }, overlay = 'none';
  function readRoute() {
    const [, a, b] = location.hash.split('/');
    const before = route.id;
    if (a === 'p' && byId[b]) route = { view: 'one', id: b };
    else if (a === 'greek') route = { view: 'greek', greek: GREEKS.some(g => g.id === b) ? b : 'delta' };
    else route = { view: 'all' };
    if (route.id !== before) overlay = 'none';
  }

  // ---- shared pieces ------------------------------------------------------
  const sideToggle = id => `<span class="seg small side" role="group" aria-label="Position">` +
    [[1, 'Long'], [-1, 'Short']].map(([v, t]) => `<button type="button" data-side="${v}" data-id="${id}" aria-pressed="${sideOf(id) === v}">${t}</button>`).join('') + '</span>';
  const sub = p => p.long !== p.name ? (p.long.match(/\((.+)\)/) || [, p.long])[1].replace(/^./, c => c.toUpperCase()) : '';
  const live = new Map(); // element -> { p, series }, used by the hover layer

  function curves(p, n) {
    const m = market(), built = build(p, state.off[p.id], m);
    return { p, built, series: [{ name: p.name, pts: sample(built, m, p.unit, state.range, sideOf(p.id), n) }] };
  }

  function visible() {
    const q = $('q').value.trim();
    if (q) return search(q);
    return list.filter(p => state.filter === 'all' || p.family === state.filter || p.group === state.filter);
  }

  function toolbar() {
    const chip = (id, t) => `<button type="button" data-filter="${id}" aria-pressed="${!$('q').value.trim() && state.filter === id}">${t}</button>`;
    return `<div class="toolbar"><div class="chips" role="group" aria-label="Product filter">
      ${chip('all', 'All')}${chip('Vanillas', 'Vanillas')}${chip('Exotics', 'Exotics')}<i></i>
      ${groups.map(g => chip(g.id, g.name)).join('')}</div>
      <div class="tools"><button type="button" class="ghost" data-all="1">All long</button><button type="button" class="ghost" data-all="-1">All short</button>
      <label><input type="checkbox" id="compact" ${state.compact ? 'checked' : ''}> Compact</label></div></div>`;
  }

  // Products in their sections, or one ranked list while searching
  function sections(render) {
    const items = visible(), q = $('q').value.trim();
    if (!items.length) return `<p class="empty">Nothing matches “<span id="miss"></span>”. Try a shorter name such as “ko”, “touch” or “digi”.</p>`;
    if (q) return `<section><h2>${items.length} result${items.length > 1 ? 's' : ''} <small>Press Enter to open the first one</small></h2>${render(items)}</section>`;
    return groups.map(g => {
      const mine = items.filter(p => p.group === g.id);
      return mine.length ? `<section><h2>${g.name} <small>${g.family}${g.sub ? ' · ' + g.sub : ''}</small></h2>${render(mine)}</section>` : '';
    }).join('');
  }

  // ---- view 1: every product x every Greek --------------------------------
  function shellAll() {
    main.innerHTML = toolbar() + `<div class="colhead" aria-hidden="true"><span></span>${GREEKS.map(g =>
      `<a href="#/greek/${g.id}" tabindex="-1" title="${g.def}"><b>${g.name}</b><small>${g.unit}</small></a>`).join('')}</div>` +
      sections(ps => ps.map(p => `<article class="row" data-row="${p.id}">
        <div class="who"><a href="#/p/${p.id}">${p.name}</a><small>${sub(p)}</small>${sideToggle(p.id)}<span class="at"></span></div>
        ${GREEKS.map(g => `<a class="mini" href="#/p/${p.id}" tabindex="-1" data-g="${g.id}" aria-label="${p.name} ${g.name}"><span class="cap">${g.name}</span><span class="num"></span><div class="plot"></div></a>`).join('')}
      </article>`).join(''));
  }

  // ---- view 2: one Greek across products ----------------------------------
  function shellGreek() {
    const g = GREEKS.find(x => x.id === route.greek);
    main.innerHTML = `<div class="greekpick"><nav class="seg" aria-label="Greek">${GREEKS.map(x =>
      `<a href="#/greek/${x.id}" ${x === g ? 'aria-current="true"' : ''}>${x.name}</a>`).join('')}</nav><p>${g.def}</p></div>` + toolbar() +
      sections(ps => `<div class="cards">${ps.map(p => `<article class="card" data-row="${p.id}">
        <header><a href="#/p/${p.id}">${p.name}</a>${sideToggle(p.id)}</header>${sub(p) ? `<small>${sub(p)}</small>` : ''}
        <a class="mini" href="#/p/${p.id}" tabindex="-1" data-g="${g.id}" aria-label="${p.name} ${g.name}"><span class="num"></span><div class="plot"></div></a><span class="at"></span>
      </article>`).join('')}</div>`);
  }

  function drawRows() {
    live.clear();
    const m = market();
    for (const row of main.querySelectorAll('[data-row]')) {
      const c = curves(byId[row.dataset.row], 90), mk = marks(c.p, c.built);
      live.set(row, c);
      for (const cell of row.querySelectorAll('[data-g]')) {
        const g = GREEKS.find(x => x.id === cell.dataset.g);
        cell.querySelector('.plot').innerHTML = svg(c.series, g, mk, domain(c.series, g)) + '<i class="cross" hidden></i>';
      }
      row.querySelectorAll('.side button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.side === sideOf(c.p.id)));
      readout(row, m.S0, false);
    }
  }

  // ---- view 3: one product in depth ---------------------------------------
  function shellOne() {
    const p = byId[route.id], i = list.indexOf(p), prev = list[(i + list.length - 1) % list.length], next = list[(i + 1) % list.length];
    const same = list.filter(x => x !== p && x.unit === p.unit);
    main.innerHTML = `<div class="crumbs"><a href="#/">← All products</a><span><a href="#/p/${prev.id}">‹ ${prev.name}</a><a href="#/p/${next.id}">${next.name} ›</a></span></div>
      <div class="detail" data-row="${p.id}">
        <aside>
          <h1>${p.long}</h1><p>${p.about}</p>${sideToggle(p.id)}
          <div class="levels">${p.levels.map(l => `<label>${l.label} <b>${tag(p, l)}</b><output data-out="${l.key}"></output>
            <input type="range" data-level="${l.key}" min="${l.min}" max="${l.max}" step="0.25" value="${offset(p, l)}"></label>`).join('')}</div>
          <label class="ov">Overlay <select id="overlay"><option value="none">None</option><option value="time">Time passing</option><option value="vol">Vol lower and higher</option>
            <optgroup label="Another product">${same.map(x => `<option value="${x.id}">${x.name}</option>`).join('')}</optgroup></select></label>
          <h2>What to notice <small id="flip"></small></h2><ul>${p.watch.map(w => `<li>${w}</li>`).join('')}</ul>
        </aside>
        <div>
          <div class="legend"><span id="keys"></span><span class="at"></span></div>
          <div class="bigs">${GREEKS.map(g => `<figure data-g="${g.id}"><figcaption><b>${g.name}</b> <small>${g.unit}</small><span class="num"></span></figcaption>
            <div class="big"><div class="yt"></div><div class="plot"></div><div class="xt"></div></div></figure>`).join('')}</div>
          <details><summary>Spot ladder</summary><div class="scroll"><table id="ladder"></table></div></details>
          <p class="units">${p.unit === 'payout'
            ? 'Notional here is the cash payout in quote currency. Delta is large because a small spot move shifts a big part of the payout.'
            : 'Notional here is in base currency, so 100% delta is the same as holding the full notional in spot.'}</p>
        </div>
      </div>`;
    $('overlay').value = overlay;
  }

  function drawOne() {
    live.clear();
    const box = main.querySelector('.detail'), p = byId[route.id], m = market(), sign = sideOf(p.id), c = curves(p, 240);
    const add = (name, built, mm) => c.series.push({ name, pts: sample(built, mm, p.unit, state.range, sign, 240) });
    const days = d => d >= 1.5 ? `${Math.round(d)} days left` : '1 day left';
    if (overlay === 'time') {
      c.series[0].name = days(state.days);
      for (const k of [3, 12]) add(days(Math.max(state.days / k, 1)), c.built, { ...m, T: Math.max(state.days / k, 1) / 365 });
    } else if (overlay === 'vol') {
      c.series[0].name = `${state.vol}% vol`;
      for (const k of [0.6, 1.6]) add(`${+(state.vol * k).toFixed(1)}% vol`, c.built, { ...m, vol: m.vol * k });
    } else if (byId[overlay]) add(byId[overlay].name, build(byId[overlay], state.off[overlay], m), m);
    live.set(box, c);

    for (const l of p.levels) box.querySelector(`[data-out="${l.key}"]`).textContent = spotText(c.built.levels[l.key]);
    box.querySelectorAll('.side button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.side === sign));
    $('flip').textContent = sign < 0 ? 'Written for a long position. Flip every sign.' : '';
    box.classList.toggle('multi', c.series.length > 1);
    $('keys').innerHTML = c.series.length > 1 ? c.series.map((s, i) => `<span class="key"><i class="k${i + 1}"></i>${s.name}</span>`).join('') : '';

    const mk = marks(p, c.built), r = state.range;
    for (const fig of box.querySelectorAll('[data-g]')) {
      const g = GREEKS.find(x => x.id === fig.dataset.g), dom = domain(c.series, g), ticks = niceTicks(dom, 4);
      fig.querySelector('.plot').innerHTML = svg(c.series, g, mk, dom, ticks) + mk.map(k => `<span class="tag" style="left:${k.x * 100}%">${k.tag}</span>`).join('') + '<i class="cross" hidden></i>';
      const flat = dom[0] === -1.18 && dom[1] === 1.18;
      fig.querySelector('.yt').innerHTML = (flat ? [0] : ticks).map(t => `<span style="top:${100 * (dom[1] - t) / (dom[1] - dom[0])}%">${t === 0 ? '0' : String(t).replace('-', '−')}</span>`).join('');
      fig.querySelector('.xt').innerHTML = [-r, -r / 2, 0, r / 2, r].map(t => `<span style="left:${50 + 50 * t / r}%">${(m.S0 * (1 + t / 100)).toFixed(dp())}</span>`).join('');
    }
    const steps = Array.from({ length: 11 }, (_, i) => -r + i * r / 5);
    $('ladder').innerHTML = `<thead><tr><th>Spot</th>${GREEKS.map(g => `<th>${g.name}</th>`).join('')}</tr></thead><tbody>` + steps.map(t => {
      const g = Pricing.greeks(c.built.legs, m.S0 * (1 + t / 100), m, m.S0, p.unit);
      return `<tr${Math.abs(t) < 1e-9 ? ' class="now"' : ''}><th>${spotText(m.S0 * (1 + t / 100))}</th>${GREEKS.map(k => `<td>${Math.abs(g[k.id]) < k.eps ? '0' : fmt(sign * g[k.id])}</td>`).join('')}</tr>`;
    }).join('') + '</tbody>';
    readout(box, m.S0, false);
  }

  // ---- hover: one crosshair across all Greeks of a product ----------------
  function readout(row, S, hovering) {
    const c = live.get(row);
    if (!c) return;
    const r = state.range / 100, x = (S / state.S0 - 1 + r) / (2 * r);
    const at = c.series.map(s => nearest(s.pts, x));
    for (const cell of row.querySelectorAll('[data-g]')) {
      const g = GREEKS.find(k => k.id === cell.dataset.g), cross = cell.querySelector('.cross');
      cell.querySelector('.num').innerHTML = at.map((a, i) => `<span>${at.length > 1 ? `<i class="k${i + 1}"></i>` : ''}${Math.abs(a[g.id]) < g.eps ? '0' : fmt(a[g.id])}</span>`).join('');
      if (cross) { cross.hidden = !hovering; cross.style.left = at[0].x * 100 + '%'; }
    }
    row.querySelector('.at').textContent = (hovering ? 'Spot ' : 'At spot ') + (hovering ? spotText(at[0].S) : state.S0.toFixed(dp()));
    row.classList.toggle('hovering', hovering);
  }
  let hovered = null;
  main.addEventListener('pointermove', e => {
    const plot = e.target.closest('.plot') || (e.target.closest('.mini') || { querySelector() {} }).querySelector('.plot');
    const row = plot && plot.closest('[data-row]');
    if (hovered && hovered !== row) { readout(hovered, state.S0, false); hovered = null; }
    if (!row) return;
    const b = plot.getBoundingClientRect(), x = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
    hovered = row;
    readout(row, state.S0 * (1 + (2 * x - 1) * state.range / 100), true);
  });
  main.addEventListener('pointerleave', () => { if (hovered) readout(hovered, state.S0, false); hovered = null; });

  // ---- render loop --------------------------------------------------------
  let queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; hovered = null; syncControls(); route.view === 'one' ? drawOne() : drawRows(); save(); });
  }
  function shell() {
    document.body.dataset.view = route.view;
    document.body.classList.toggle('compact', state.compact);
    document.querySelectorAll('#views a').forEach(a => a.dataset.view === route.view ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
    document.title = (route.view === 'one' ? byId[route.id].name + ' · ' : '') + 'FX Greeks';
    ({ all: shellAll, greek: shellGreek, one: shellOne })[route.view]();
    if ($('miss')) $('miss').textContent = $('q').value.trim();
    draw();
  }

  // ---- controls -----------------------------------------------------------
  const toDays = v => Math.round(730 ** (v / 1000)), fromDays = d => 1000 * Math.log(d) / Math.log(730);
  const tenors = [['1D', 1], ['1W', 7], ['1M', 30], ['3M', 91], ['6M', 182], ['1Y', 365]];
  $('tenors').innerHTML = tenors.map(([t, d]) => `<button type="button" data-days="${d}">${t}</button>`).join('');
  function syncControls() {
    for (const k of ['vol', 'S0', 'rd', 'rf', 'range']) if (document.activeElement !== $(k) || $(k).type === 'range') $(k).value = state[k];
    $('T').value = fromDays(state.days);
    $('volOut').textContent = state.vol.toFixed(1) + '%';
    $('TOut').textContent = state.days + (state.days === 1 ? ' day' : ' days');
    document.querySelectorAll('[data-days]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.days === state.days));
  }
  $('vol').oninput = e => { state.vol = +e.target.value; draw(); };
  $('T').oninput = e => { state.days = toDays(+e.target.value); draw(); };
  $('range').onchange = e => { state.range = +e.target.value; draw(); };
  $('tenors').onclick = e => { if (e.target.dataset.days) { state.days = +e.target.dataset.days; draw(); } };
  for (const k of ['S0', 'rd', 'rf']) {
    $(k).oninput = e => { const v = e.target.valueAsNumber; if (Number.isFinite(v) && e.target.checkValidity()) { state[k] = v; draw(); } };
    $(k).onblur = () => syncControls();
  }
  $('reset').onclick = () => { state = { ...defaults(), filter: state.filter, compact: state.compact }; overlay = 'none'; shell(); };

  main.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.side || b.dataset.all) $('q').value = $('q').value.replace(/\b(long|short)\b\s*/gi, '');
    if (b.dataset.side) { state.side[b.dataset.id] = +b.dataset.side; draw(); }
    if (b.dataset.all) { for (const p of list) state.side[p.id] = +b.dataset.all; draw(); }
    if (b.dataset.filter) {
      state.filter = b.dataset.filter; $('q').value = ''; shell(); window.scrollTo(0, 0);
      main.querySelector(`[data-filter="${state.filter}"]`).focus();
    }
  });
  main.addEventListener('input', e => {
    if (e.target.dataset.level) { (state.off[route.id] = state.off[route.id] || {})[e.target.dataset.level] = +e.target.value; draw(); }
    if (e.target.id === 'overlay') { overlay = e.target.value; draw(); }
    if (e.target.id === 'compact') { state.compact = e.target.checked; document.body.classList.toggle('compact', state.compact); save(); }
  });

  $('q').addEventListener('input', () => {
    if (route.view === 'one') { history.pushState(null, '', '#/'); readRoute(); }
    shell(); window.scrollTo(0, 0);
  });
  $('q').addEventListener('keydown', e => {
    if (e.key === 'Enter' && $('q').value.trim() && visible().length) {
      location.hash = '#/p/' + visible()[0].id; $('q').blur();
    }
    if (e.key === 'Escape') { $('q').value = ''; $('q').blur(); if (route.view !== 'one') shell(); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !/INPUT|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('q').focus(); }
  });

  const isDark = () => theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const paint = () => { if (theme) document.documentElement.dataset.theme = theme; $('theme').textContent = isDark() ? 'Light' : 'Dark'; };
  $('theme').onclick = () => { theme = isDark() ? 'light' : 'dark'; paint(); save(); };
  paint();

  new ResizeObserver(() => document.documentElement.style.setProperty('--top', $('top').offsetHeight + 'px')).observe($('top'));
  let scrolls = {}, last = location.hash;
  window.addEventListener('hashchange', () => {
    scrolls[last] = lastY; last = location.hash;
    const typed = $('q').value; readRoute();
    if (route.view === 'one' && typed) { state.side[route.id] = sideOf(route.id); $('q').value = ''; }
    shell(); window.scrollTo(0, route.view === 'one' ? 0 : scrolls[last] || 0);
  });
  let lastY = 0;
  window.addEventListener('scroll', () => { lastY = window.scrollY; }, { passive: true });
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  readRoute(); shell();
})();
