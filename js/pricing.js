/*
 * Pricing engine: Garman-Kohlhagen (flat vol, constant rates), all closed form.
 *
 * Every product is a sum of "legs". A leg is a piecewise-linear payoff at expiry
 *     payoff(S_T) = alpha + beta * S_T   on a < S_T < b
 * optionally killed by a continuously monitored lower barrier L and/or upper barrier H.
 *
 * The density of log-spot at expiry, conditional on not touching the barriers, is a
 * weighted sum of normal densities (method of images). So each leg is just a sum of
 * N(.) terms, whether it is a vanilla, a digital, a single or a double barrier.
 */
(function (root) {
  'use strict';

  // Cumulative normal, double precision (Hart 1968 / West 2005). Accurate tails and
  // smoothness matter here because second-order Greeks are taken by finite difference.
  function N(x) {
    const z = Math.abs(x);
    let c;
    if (z > 37) c = 0;
    else {
      const e = Math.exp(-z * z / 2);
      if (z < 7.07106781186547) {
        let n = 3.52624965998911e-2 * z + 0.700383064443688;
        n = n * z + 6.37396220353165; n = n * z + 33.912866078383;
        n = n * z + 112.079291497871; n = n * z + 221.213596169931;
        n = n * z + 220.206867912376;
        let d = 8.83883476483184e-2 * z + 1.75566716318264;
        d = d * z + 16.064177579207; d = d * z + 86.7807322029461;
        d = d * z + 296.564248779674; d = d * z + 637.333633378831;
        d = d * z + 793.826512519948; d = d * z + 440.413735824752;
        c = e * n / d;
      } else {
        let b = z + 0.65;
        b = z + 4 / b; b = z + 3 / b; b = z + 2 / b; b = z + 1 / b;
        c = e / b / 2.506628274631;
      }
    }
    return x > 0 ? 1 - c : c;
  }

  // N(b) - N(a), evaluated in whichever tail keeps the precision.
  function dN(a, b) { return a > 0 ? N(-a) - N(-b) : N(b) - N(a); }

  const isAlive = (leg, S) => (leg.L == null || S > leg.L) && (leg.H == null || S < leg.H);

  // Value of a leg, assuming it is still alive. This expression is smooth in S even
  // through the barrier, which is what lets us take clean Greeks right next to it.
  function legValue(leg, S, m) {
    const x = Math.log(S), v2 = m.vol * m.vol, s = m.vol * Math.sqrt(m.T);
    const mu = m.rd - m.rf - v2 / 2, k = mu / v2;
    const hasL = leg.L != null, hasH = leg.H != null;
    const l = hasL ? Math.log(leg.L) : -Infinity, h = hasH ? Math.log(leg.H) : Infinity;

    const images = [[1, x]]; // [weight, start point]
    if (hasL && hasH) {
      const w = h - l;
      // Drift so strong that survival probability is below e^-40: worth nothing
      if (Math.abs(k) * w - k * k * v2 * m.T / 2 < -40) return 0;
      const n = Math.min(60, Math.ceil(4 * s / w + Math.abs(mu) * m.T / w) + 2);
      images.length = 0;
      for (let i = -n; i <= n; i++) {
        images.push([Math.exp(k * 2 * i * w), x + 2 * i * w]);
        const y = 2 * l - x + 2 * i * w;
        images.push([-Math.exp(k * (y - x)), y]);
      }
    } else if (hasL || hasH) {
      const y = 2 * (hasL ? l : h) - x;
      images.push([-Math.exp(k * (y - x)), y]);
    }

    let total = 0;
    for (const g of leg.segs) {
      const a = Math.max(g.a > 0 ? Math.log(g.a) : -Infinity, l);
      const b = Math.min(g.b < Infinity ? Math.log(g.b) : Infinity, h);
      if (a >= b) continue;
      for (const [w, y] of images) {
        const mean = y + mu * m.T, za = (a - mean) / s, zb = (b - mean) / s;
        let t = 0;
        if (g.alpha) t += g.alpha * dN(za, zb);
        if (g.beta) t += g.beta * Math.exp(mean + s * s / 2) * dN(za - s, zb - s);
        if (t !== 0 && w < Infinity) total += w * t; // far images can overflow while their mass is 0
      }
    }
    return Math.exp(-m.rd * m.T) * total;
  }

  // Price of a list of legs. `at` fixes which side of each barrier we are on.
  function price(legs, S, m, at) {
    const ref = at == null ? S : at;
    let v = 0;
    for (const leg of legs) if (isAlive(leg, ref)) v += leg.w * legValue(leg, S, m);
    return v;
  }

  // Value at expiry if spot finishes at S (and any barrier beyond S has been touched).
  function payoff(legs, S) {
    let v = 0;
    for (const leg of legs) {
      if (!isAlive(leg, S)) continue;
      for (const g of leg.segs) if (S > g.a && S <= g.b) v += leg.w * (g.alpha + g.beta * S);
    }
    return v;
  }

  // Raw partial derivatives by central difference, bumps scaled to the distribution width.
  function rawGreeks(legs, S, m) {
    const f = (s, vol) => price(legs, s, vol === m.vol ? m : { ...m, vol }, S);
    const hs = S * Math.min(1e-3, 2e-3 * m.vol * Math.sqrt(m.T)), hv = m.vol * 2e-3;
    const up = m.vol + hv, dn = m.vol - hv;
    const v0 = f(S, m.vol), su = f(S + hs, m.vol), sd = f(S - hs, m.vol);
    const vu = f(S, up), vd = f(S, dn);
    return {
      value: v0,
      delta: (su - sd) / (2 * hs),
      gamma: (su - 2 * v0 + sd) / (hs * hs),
      vega: (vu - vd) / (2 * hv),
      volga: (vu - 2 * v0 + vd) / (hv * hv),
      vanna: (f(S + hs, up) - f(S - hs, up) - f(S + hs, dn) + f(S - hs, dn)) / (4 * hs * hv),
    };
  }

  /*
   * Desk-style units, all in % of notional. S0 is the reference spot.
   *   unit 'notional': notional is 1 unit of base ccy   (vanillas and barriers)
   *   unit 'payout'  : notional is 1 unit of quote ccy  (digitals and touches)
   */
  function greeks(legs, S, m, S0, unit) {
    const g = rawGreeks(legs, S, m), n = unit === 'payout' ? 1 : S0, pct = 100;
    return {
      value: pct * g.value / n,
      delta: pct * g.delta * S0 / n,
      gamma: pct * g.gamma * S0 * S0 * 0.01 / n, // change in delta per 1% spot
      vega: pct * g.vega * 0.01 / n,             // per 1 vol
      vanna: pct * g.vanna * S0 * 0.01 / n,      // change in delta per 1 vol
      volga: pct * g.volga * 1e-4 / n,           // change in vega per 1 vol
    };
  }

  root.Pricing = { N, price, payoff, rawGreeks, greeks, isAlive };
})(typeof window !== 'undefined' ? window : globalThis);
