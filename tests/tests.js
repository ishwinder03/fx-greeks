/* Engine tests. Open tests/index.html in a browser to run them. */
(function (root) {
  'use strict';
  const P = root.Pricing, R = root.Products, out = [];
  const check = (name, err, tol) => out.push({ name, err, ok: Math.abs(err) <= tol });
  const m = { vol: 0.10, T: 0.5, rd: 0.045, rf: 0.015, S0: 1.1 };

  // 1. Vanilla against textbook Garman-Kohlhagen Greeks
  {
    const S = 1.13, K = 1.1, s = m.vol * Math.sqrt(m.T), pdf = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
    const d1 = (Math.log(S / K) + (m.rd - m.rf + m.vol ** 2 / 2) * m.T) / s, d2 = d1 - s;
    const qf = Math.exp(-m.rf * m.T), qd = Math.exp(-m.rd * m.T), vega = S * qf * pdf(d1) * Math.sqrt(m.T);
    const g = P.rawGreeks(R.byId.call.legs({ K }), S, m);
    check('call price', g.value - (S * qf * P.N(d1) - K * qd * P.N(d2)), 1e-12);
    check('call delta', g.delta - qf * P.N(d1), 1e-5);
    check('call gamma', g.gamma / (qf * pdf(d1) / (S * s)) - 1, 1e-4);
    check('call vega', g.vega / vega - 1, 1e-4);
    check('call vanna', g.vanna / (-qf * pdf(d1) * d2 / m.vol) - 1, 1e-4);
    check('call volga', g.volga / (vega * d1 * d2 / m.vol) - 1, 1e-4);
  }

  // 2. Independent check of the path-dependent products: Crank-Nicolson PDE in log-spot
  function pde(pay, S, L, H, rebate) {
    const x0 = Math.log(S), w = 9 * m.vol * Math.sqrt(m.T);
    const lo = L ? Math.log(L) : x0 - w, hi = H ? Math.log(H) : x0 + w;
    const nx = 3000, nt = 3000, dx = (hi - lo) / nx, dt = m.T / nt, mu = m.rd - m.rf - m.vol ** 2 / 2;
    const v2 = m.vol ** 2, A = v2 / 2 / dx / dx - mu / 2 / dx, B = -v2 / dx / dx - m.rd, C = v2 / 2 / dx / dx + mu / 2 / dx;
    // cell-averaged payoff keeps strike / digital discontinuities accurate
    let v = Array.from({ length: nx + 1 }, (_, i) => {
      let t = 0; for (let j = 0; j < 20; j++) t += pay(Math.exp(lo + (i + (j + .5) / 20 - .5) * dx)); return t / 20;
    });
    const edge = (side, t) => {
      if (side === 'L' ? L : H) return rebate * Math.exp(-m.rd * t);
      const s = Math.exp((side === 'L' ? lo : hi) + (m.rd - m.rf) * t); return Math.exp(-m.rd * t) * pay(s);
    };
    v[0] = edge('L', 0); v[nx] = edge('H', 0);
    let t = 0;
    const step = (h, th) => {
      t += h;
      const c = new Float64Array(nx + 1), d = new Float64Array(nx + 1), n = new Float64Array(nx + 1);
      const a = -th * h * A, b = 1 - th * h * B, cc = -th * h * C, e = (1 - th) * h;
      n[0] = d[0] = edge('L', t); n[nx] = edge('H', t);
      for (let i = 1; i < nx; i++) {
        const rhs = v[i] + e * (A * v[i - 1] + B * v[i] + C * v[i + 1]), q = b - a * c[i - 1];
        c[i] = cc / q; d[i] = (rhs - a * d[i - 1]) / q;
      }
      for (let i = nx - 1; i > 0; i--) n[i] = d[i] - c[i] * n[i + 1];
      v = n;
    };
    for (let i = 0; i < 4; i++) step(dt / 2, 1); // implicit start-up damps oscillation
    for (let i = 2; i < nt; i++) step(dt, 0.5);
    const p = (x0 - lo) / dx, i = Math.min(nx - 1, Math.floor(p)), f = p - i;
    return v[i] * (1 - f) + v[i + 1] * f;
  }
  const K = 1.1, S = 1.09, c = s => Math.max(s - K, 0), pu = s => Math.max(K - s, 0), one = () => 1;
  const L = 1.04, H = 1.18, px = id => P.price(R.byId[id].legs({ K, L, H }, m), S, m);
  for (const [id, pay, l, h, reb] of [
    ['kocall', c, L, 0, 0], ['koput', pu, 0, H, 0], ['rkocall', c, 0, H, 0], ['rkoput', pu, L, 0, 0],
    ['dkocall', c, L, H, 0], ['dkoput', pu, L, H, 0], ['dnt', one, L, H, 0], ['ntu', one, 0, H, 0], ['ntd', one, L, 0, 0],
    ['otu', () => 0, 0, H, 1], ['otd', () => 0, L, 0, 1], ['dot', () => 0, L, H, 1],
    ['digicall', s => +(s > K), 0, 0, 0], ['digirange', s => +(s > L && s < H), 0, 0, 0],
    ['ekocall', s => s < H ? c(s) : 0, 0, 0, 0], ['ekiput', s => s < L ? pu(s) : 0, 0, 0, 0],
  ]) check(`${id} vs PDE`, px(id) - pde(pay, S, l, h, reb), id.match(/^(ot|nt|d[no]t|digi)/) ? 2e-4 : 1e-5);

  // 3. Exact identities, on both sides of the barriers
  const sum = (ids, S) => ids.reduce((t, i) => t + P.price(R.byId[i].legs({ K, L, H }, m), S, m), 0);
  const df = Math.exp(-m.rd * m.T);
  let e = 0;
  for (let s = 0.95; s < 1.3; s += 0.01) {
    for (const t of ['call', 'put']) for (const [o, i] of [['ko', 'ki'], ['rko', 'rki'], ['eko', 'eki'], ['dko', 'dki']])
      e = Math.max(e, Math.abs(sum([o + t, i + t], s) - sum([t], s)));
  }
  check('knock-in + knock-out = vanilla', e, 1e-12);
  e = 0;
  for (let s = 0.95; s < 1.3; s += 0.01) for (const pr of [['otu', 'ntu'], ['otd', 'ntd'], ['dot', 'dnt'], ['digicall', 'digiput']])
    e = Math.max(e, Math.abs(sum(pr, s) - df));
  check('touch + no-touch = discounted cash', e, 1e-12);

  // 4. Values vanish at a live knock-out barrier
  for (const [id, B] of [['rkocall', H], ['kocall', L], ['dkocall', H], ['dkocall', L], ['dnt', H]])
    check(`${id} is zero at ${B}`, P.price(R.byId[id].legs({ K, L, H }, m), B * (1 + (B === H ? -1 : 1) * 1e-9), m), 1e-6);

  // 5. No NaN or blow-up anywhere at the extremes of the inputs
  let bad = [];
  for (const p of R.list) for (const vol of [0.02, 0.4]) for (const T of [1 / 365, 2]) for (const [rd, rf] of [[0, 0], [0.4, 0.02], [0, 0.1]]) {
    const mk = { vol, T, rd, rf, S0: 1.1 }, b = R.build(p, null, mk);
    for (let x = -20; x <= 20; x += 0.5) {
      const g = P.greeks(b.legs, 1.1 * (1 + x / 100), mk, 1.1, p.unit);
      const lim = p.unit === 'payout' ? 100.001 : 121;
      if (!Object.values(g).every(Number.isFinite) || (p.group !== 'strategies' && (g.value < -1e-6 || g.value > lim)))
        bad.push(`${p.id} vol=${vol} T=${T.toFixed(3)} rd=${rd} x=${x} v=${g.value}`);
    }
  }
  check('stable at extreme inputs ' + bad.slice(0, 5).join('; '), bad.length, 0);

  root.TestResults = out;
})(typeof window !== 'undefined' ? window : globalThis);
