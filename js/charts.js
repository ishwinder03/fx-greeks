/* Curve sampling and SVG drawing. Charts stretch to their box; all text is HTML. */
(function (root) {
  'use strict';
  const P = root.Pricing;

  const GREEKS = [
    { id: 'value', name: 'Value', unit: '% of notional', eps: 1e-3, def: 'What the option is worth today. The dashed line is the payoff at expiry.' },
    { id: 'delta', name: 'Delta', unit: '% of notional', eps: 1e-2, def: 'Spot exposure: how much base currency the position behaves like.' },
    { id: 'gamma', name: 'Gamma', unit: 'delta per 1% spot', eps: 1e-3, def: 'How much delta changes when spot moves 1%.' },
    { id: 'vega', name: 'Vega', unit: 'value per 1 vol', eps: 1e-4, def: 'How much value changes when implied vol rises 1 point.' },
    { id: 'vanna', name: 'Vanna', unit: 'delta per 1 vol', eps: 1e-3, def: 'How much delta changes when vol rises 1 point. Equally, how vega changes as spot moves.' },
    { id: 'volga', name: 'Volga', unit: 'vega per 1 vol', eps: 1e-5, def: 'How much vega changes when vol rises 1 point. Convexity in vol.' },
  ];

  // Sample all Greeks across spot. Extra points cluster around strikes and barriers, and
  // the curve is split where a live barrier makes the Greeks jump.
  function sample(built, m, unit, range, sign, n) {
    const lo = m.S0 * (1 - range / 100), hi = m.S0 * (1 + range / 100);
    const breaks = new Set(), xs = new Set([m.S0]);
    for (const g of built.legs) for (const b of [g.L, g.H]) if (b != null) breaks.add(b);
    for (let i = 0; i <= n; i++) xs.add(lo + (hi - lo) * i / n);
    const s = m.vol * Math.sqrt(m.T);
    for (const lv of Object.values(built.levels))
      for (const k of [0, 0.15, 0.3, 0.5, 0.75, 1, 1.35, 1.75, 2.25, 3]) { xs.add(lv * Math.exp(k * s)); xs.add(lv * Math.exp(-k * s)); }
    for (const b of breaks) { xs.delete(b); xs.add(b * (1 - 1e-9)); xs.add(b * (1 + 1e-9)); }
    const cuts = [...breaks];
    const pts = [...xs].filter(x => x >= lo && x <= hi).sort((a, b) => a - b).map(S => {
      const g = P.greeks(built.legs, S, m, m.S0, unit);
      for (const k in g) g[k] *= sign;
      g.payoff = sign * 100 * P.payoff(built.legs, S) / (unit === 'payout' ? 1 : m.S0);
      g.S = S; g.x = (S - lo) / (hi - lo); g.zone = cuts.filter(c => S > c).length;
      return g;
    });
    return pts;
  }

  function nearest(pts, x) {
    let a = 0, b = pts.length - 1;
    while (b - a > 1) { const c = (a + b) >> 1; if (pts[c].x < x) a = c; else b = c; }
    return x - pts[a].x < pts[b].x - x ? pts[a] : pts[b];
  }

  function domain(series, greek) {
    let lo = 0, hi = 0;
    for (const s of series) for (const p of s.pts) {
      lo = Math.min(lo, p[greek.id]); hi = Math.max(hi, p[greek.id]);
      if (greek.id === 'value') { lo = Math.min(lo, p.payoff); hi = Math.max(hi, p.payoff); }
    }
    if (hi - lo < greek.eps) { lo = -1; hi = 1; }
    const pad = (hi - lo) * 0.09;
    return [lo - pad, hi + pad];
  }

  const W = 1000, H = 1000, f = v => v.toFixed(1);

  function svg(series, greek, marks, dom, ticks) {
    const y = v => H * (dom[1] - v) / (dom[1] - dom[0]), y0 = f(y(0));
    let out = '';
    for (const t of ticks || []) if (t !== 0) out += `<path class="grid" d="M0 ${f(y(t))}H${W}"/>`;
    for (const k of marks) out += `<path class="${k.barrier ? 'barrier' : 'strike'}" d="M${f(k.x * W)} 0V${H}"/>`;
    const zones = s => { const z = []; for (const p of s.pts) (z[p.zone] = z[p.zone] || []).push(p); return z.filter(Boolean); };
    if (series.length === 1) for (const z of zones(series[0])) {
      const area = clamp => `M${f(z[0].x * W)} ${y0}` + z.map(p => `L${f(p.x * W)} ${f(y(clamp(p[greek.id])))}`).join('') + `L${f(z[z.length - 1].x * W)} ${y0}Z`;
      out += `<path class="pos" d="${area(v => Math.max(v, 0))}"/><path class="neg" d="${area(v => Math.min(v, 0))}"/>`;
    }
    out += `<path class="zero" d="M0 ${y0}H${W}"/>`;
    const line = (z, key) => 'M' + z.map(p => `${f(p.x * W)} ${f(y(p[key]))}`).join('L');
    if (greek.id === 'value' && series.length === 1) for (const z of zones(series[0])) out += `<path class="payoff" d="${line(z, 'payoff')}"/>`;
    for (let i = series.length - 1; i >= 0; i--) for (const z of zones(series[i])) out += `<path class="line s${i + 1}" d="${line(z, greek.id)}"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${out}</svg>`;
  }

  function niceTicks([lo, hi], count) {
    const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * mag).find(k => k >= raw);
    const t = [];
    for (let i = Math.ceil(lo / step); i * step <= hi; i++) t.push(i === 0 ? 0 : +(i * step).toPrecision(8));
    return t;
  }

  function fmt(v) {
    const a = Math.abs(v), d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3;
    const s = v.toFixed(d);
    return +s === 0 ? '0' : s.replace('-', '−');
  }

  root.Charts = { GREEKS, sample, nearest, domain, svg, niceTicks, fmt };
})(window);
