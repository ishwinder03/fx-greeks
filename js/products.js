/* Product catalogue. Levels are stored as % offsets from reference spot. */
(function (root) {
  'use strict';
  const P = root.Pricing, INF = Infinity;

  // Payoff building blocks
  const call = K => [{ a: K, b: INF, alpha: -K, beta: 1 }];
  const put = K => [{ a: 0, b: K, alpha: K, beta: -1 }];
  const cash = (a, b) => [{ a, b, alpha: 1, beta: 0 }];
  const clip = (segs, lo, hi) => segs.map(g => ({ ...g, a: Math.max(g.a, lo), b: Math.min(g.b, hi) })).filter(g => g.a < g.b);
  const leg = (w, segs, L, H) => ({ w, segs, L, H });
  // knock-in = same payoff without the barrier, minus the knock-out
  const knockIn = (segs, L, H) => [leg(1, segs), leg(-1, segs, L, H)];

  const lv = (key, label, off, min, max) => ({ key, label, off, min, max });
  const K0 = lv('K', 'Strike', 0, -10, 10);
  const up = (off, label) => lv('H', label || 'Upper barrier', off, 0.5, 20);
  const dn = (off, label) => lv('L', label || 'Lower barrier', off, -20, -0.5);

  const groups = [
    { id: 'vanilla', family: 'Vanillas', name: 'Calls and puts' },
    { id: 'strategies', family: 'Vanillas', name: 'Strategies' },
    { id: 'touches', family: 'Exotics', name: 'Touches' },
    { id: 'digitals', family: 'Exotics', name: 'Digitals' },
    { id: 'regular', family: 'Exotics', name: 'Regular barriers', sub: 'American, barrier out of the money' },
    { id: 'reverse', family: 'Exotics', name: 'Reverse barriers', sub: 'American, barrier in the money' },
    { id: 'european', family: 'Exotics', name: 'European barriers', sub: 'Barrier observed at expiry only' },
    { id: 'double', family: 'Exotics', name: 'Double barriers', sub: 'American, both sides live' },
  ];

  const list = [
    // ---------------------------------------------------------------- vanillas
    { id: 'call', group: 'vanilla', name: 'Call', tags: 'vanilla european base call',
      levels: [K0], legs: l => [leg(1, call(l.K))],
      about: 'Right to buy the base currency at the strike.',
      watch: ['Gamma and vega both peak close to the strike, and both are always positive when you are long.',
        'Vanna changes sign around the strike: a higher vol raises the delta of an OTM call and lowers the delta of an ITM call.',
        'Volga is close to zero at the money and positive in the wings. That is why wings are the way to own vol of vol.'] },
    { id: 'put', group: 'vanilla', name: 'Put', tags: 'vanilla european base put',
      levels: [K0], legs: l => [leg(1, put(l.K))],
      about: 'Right to sell the base currency at the strike.',
      watch: ['Gamma, vega, vanna and volga are identical to the call with the same strike. That is put-call parity: the two differ only by a forward.',
        'Only the delta moves, shifted down by the discounted base-currency notional.'] },

    // -------------------------------------------------------------- strategies
    { id: 'straddle', group: 'strategies', name: 'Straddle', tags: 'atm vol call put',
      levels: [K0], legs: l => [leg(1, call(l.K)), leg(1, put(l.K))],
      about: 'Long a call and a put at the same strike. The standard ATM vol trade.',
      watch: ['Delta is near zero at the strike and swings to plus or minus 100% as spot leaves it.',
        'It is the purest gamma and vega position, but has almost no vanna or volga at the money.'] },
    { id: 'strangle', group: 'strategies', name: 'Strangle', tags: 'wings vol call put otm',
      levels: [lv('K1', 'Put strike', -3, -15, -0.25), lv('K2', 'Call strike', 3, 0.25, 15)],
      legs: l => [leg(1, put(l.K1)), leg(1, call(l.K2))],
      about: 'Long an OTM put and an OTM call.',
      watch: ['Less gamma and vega at spot than the straddle, but clearly long volga between the strikes.',
        'Close to expiry gamma splits into two humps, one on each strike.'] },
    { id: 'rr', group: 'strategies', name: 'Risk reversal', tags: 'rr riskie skew collar call put',
      levels: [lv('K1', 'Put strike (short)', -3, -15, -0.25), lv('K2', 'Call strike (long)', 3, 0.25, 15)],
      legs: l => [leg(1, call(l.K2)), leg(-1, put(l.K1))],
      about: 'Long an OTM call, short an OTM put. The market instrument for skew.',
      watch: ['Vega is roughly zero at spot but vanna is not: this is the vanna trade.',
        'You get longer vega as spot rises towards the call and shorter vega as it falls towards the put. Gamma does the same.'] },
    { id: 'fly', group: 'strategies', name: 'Butterfly', tags: 'fly flies vega neutral strangle straddle smile kurtosis wings',
      levels: [lv('K1', 'Put wing', -3, -15, -0.25), lv('K', 'Straddle strike', 0, -5, 5), lv('K2', 'Call wing', 3, 0.25, 15)],
      legs: (l, m) => {
        const wings = [leg(1, put(l.K1)), leg(1, call(l.K2))], body = [leg(1, call(l.K)), leg(1, put(l.K))];
        // capped, because the ratio is meaningless when the straddle has no vega left
        const vb = P.rawGreeks(body, m.S0, m).vega;
        const r = vb > 1e-9 * m.S0 ? Math.min(5, Math.max(0, P.rawGreeks(wings, m.S0, m).vega / vb)) : 1;
        return wings.concat(body.map(b => ({ ...b, w: -r })));
      },
      about: 'Long the strangle, short enough straddle to be vega-neutral at spot. The market instrument for smile curvature.',
      watch: ['Vega is zero at spot by construction and volga is positive: this is the volga trade.',
        'All legs share one expiry, so vega-neutral also means roughly gamma-neutral at spot.',
        'Overlay time passing: the short straddle takes over and you end up short gamma in the middle, long gamma at the wings.',
        'The straddle is weighted on your current inputs, so its size changes as you move vol, expiry or strikes.'] },
    { id: 'callspread', group: 'strategies', name: 'Call spread', tags: 'bull vertical',
      levels: [lv('K1', 'Long strike', 0, -10, 10), lv('K2', 'Short strike', 3, -10, 15)],
      legs: l => [leg(1, call(l.K1)), leg(-1, call(l.K2))],
      about: 'Long a call, short a higher-strike call.',
      watch: ['Gamma and vega are positive near the long strike and negative near the short strike.',
        'Squeeze the strikes together and the shape turns into a digital call. That is how digitals are replicated and hedged.'] },
    { id: 'putspread', group: 'strategies', name: 'Put spread', tags: 'bear vertical',
      levels: [lv('K2', 'Long strike', 0, -10, 10), lv('K1', 'Short strike', -3, -15, 10)],
      legs: l => [leg(1, put(l.K2)), leg(-1, put(l.K1))],
      about: 'Long a put, short a lower-strike put.',
      watch: ['Mirror image of the call spread: long gamma and vega near the long strike, short near the lower one.'] },
    { id: 'seagull', group: 'strategies', name: 'Seagull', tags: 'call spread short put hedge',
      levels: [lv('K1', 'Short put strike', -3, -15, -0.25), lv('K', 'Long call strike', 0, -5, 5), lv('K2', 'Short call strike', 4, 0.25, 15)],
      legs: l => [leg(1, call(l.K)), leg(-1, call(l.K2)), leg(-1, put(l.K1))],
      about: 'A call spread cheapened by selling an OTM put.',
      watch: ['Long delta everywhere, but you are net short options: usually short gamma and short vega, most of all near the two strikes you sold.',
        'Overlay time passing: a pocket of long gamma opens up around the middle strike.'] },

    // ----------------------------------------------------------------- touches
    { id: 'otu', group: 'touches', name: 'One-touch up', tags: 'ot american digital binary touch higher', unit: 'payout',
      levels: [up(4, 'Touch level')], legs: l => [leg(1, cash(0, INF)), leg(-1, cash(0, INF), null, l.H)],
      about: 'Pays 1 at expiry if spot trades at or above the barrier at any time.',
      watch: ['Worth roughly twice the matching digital: once spot is at the barrier, it is about 50/50 which side it finishes.',
        'Delta keeps building as spot approaches the barrier, then drops to zero the moment it touches. That delta has to be unwound there.',
        'Vega peaks roughly one standard deviation from the barrier and fades to zero at it, so vanna flips sign on the way in.'] },
    { id: 'otd', group: 'touches', name: 'One-touch down', tags: 'ot american digital binary touch lower', unit: 'payout',
      levels: [dn(-4, 'Touch level')], legs: l => [leg(1, cash(0, INF)), leg(-1, cash(0, INF), l.L)],
      about: 'Pays 1 at expiry if spot trades at or below the barrier at any time.',
      watch: ['Mirror image of the one-touch up: delta is negative and grows into the barrier.',
        'Long gamma while untouched. Everything goes to zero after the touch, leaving a fixed cash payment.'] },
    { id: 'ntu', group: 'touches', name: 'No-touch up', tags: 'nt american digital binary', unit: 'payout',
      levels: [up(4, 'Barrier')], legs: l => [leg(1, cash(0, INF), null, l.H)],
      about: 'Pays 1 at expiry if spot never trades at or above the barrier.',
      watch: ['No-touch plus one-touch is a certain payment, so every Greek is exactly the negative of the one-touch.'] },
    { id: 'ntd', group: 'touches', name: 'No-touch down', tags: 'nt american digital binary', unit: 'payout',
      levels: [dn(-4, 'Barrier')], legs: l => [leg(1, cash(0, INF), l.L)],
      about: 'Pays 1 at expiry if spot never trades at or below the barrier.',
      watch: ['The negative of the one-touch down: short gamma, and short vega over most of the range.'] },
    { id: 'dnt', group: 'touches', name: 'Double no-touch', tags: 'dnt range binary', unit: 'payout',
      levels: [dn(-4), up(4)], legs: l => [leg(1, cash(0, INF), l.L, l.H)],
      about: 'Pays 1 at expiry if spot never touches either barrier. A bet that realised vol stays low.',
      watch: ['Short gamma and short vega in the middle of the range: you want nothing to happen.',
        'Delta is near zero in the centre and always points back towards it.',
        'Shorten the expiry and the risk moves out of the centre and piles up at the barriers.'] },
    { id: 'dot', group: 'touches', name: 'Double one-touch', tags: 'dot binary range break', unit: 'payout',
      levels: [dn(-4), up(4)], legs: l => [leg(1, cash(0, INF)), leg(-1, cash(0, INF), l.L, l.H)],
      about: 'Pays 1 at expiry if spot touches either barrier.',
      watch: ['The negative of the double no-touch: long gamma and long vega in the middle of the range.'] },

    // ---------------------------------------------------------------- digitals
    { id: 'digicall', group: 'digitals', name: 'Digital call', tags: 'digi european binary cash or nothing up', unit: 'payout',
      levels: [K0], legs: l => [leg(1, cash(l.K, INF))],
      about: 'Pays 1 if spot finishes above the strike. Only expiry matters.',
      watch: ['Think of it as a very tight call spread. Its delta has the shape of a vanilla gamma.',
        'Gamma and vega are positive below the strike and negative above it.',
        'Near expiry delta spikes at the strike. That is pin risk, and why desks book digitals as call spreads.'] },
    { id: 'digiput', group: 'digitals', name: 'Digital put', tags: 'digi european binary cash or nothing down', unit: 'payout',
      levels: [K0], legs: l => [leg(1, cash(0, l.K))],
      about: 'Pays 1 if spot finishes below the strike. Only expiry matters.',
      watch: ['Digital call plus digital put is a certain payment, so all Greeks are the negative of the digital call.'] },
    { id: 'digirange', group: 'digitals', name: 'Digital range', tags: 'digi range european binary double', unit: 'payout',
      levels: [dn(-4, 'Lower strike'), up(4, 'Upper strike')], legs: l => [leg(1, cash(l.L, l.H))],
      about: 'Pays 1 if spot finishes between the two strikes, whatever happens on the way.',
      watch: ['The European cousin of the double no-touch. It is worth more, because spot may leave the range and come back.',
        'Greeks carry on past the strikes instead of stopping dead.'] },

    // -------------------------------------------------------- regular barriers
    { id: 'kocall', group: 'regular', name: 'KO call', long: 'Knock-out call (down-and-out)', tags: 'american regular knockout knock out down and out doc barrier',
      levels: [K0, dn(-3, 'Knock-out')], legs: l => [leg(1, call(l.K), l.L)],
      about: 'A call that dies if spot trades down to the barrier. The barrier is on the out-of-the-money side.',
      watch: ['There is no intrinsic value at the barrier, so the knock-out is fairly gentle.',
        'More delta than the vanilla call, with less gamma and less vega.',
        'Far above the barrier it is just the vanilla call.'] },
    { id: 'koput', group: 'regular', name: 'KO put', long: 'Knock-out put (up-and-out)', tags: 'american regular knockout knock out up and out uop barrier',
      levels: [K0, up(3, 'Knock-out')], legs: l => [leg(1, put(l.K), null, l.H)],
      about: 'A put that dies if spot trades up to the barrier. The barrier is on the out-of-the-money side.',
      watch: ['Mirror image of the KO call: more negative delta than the vanilla put, with less gamma and vega.'] },
    { id: 'kicall', group: 'regular', name: 'KI call', long: 'Knock-in call (down-and-in)', tags: 'american regular knockin knock in down and in dic barrier',
      levels: [K0, dn(-3, 'Knock-in')], legs: l => knockIn(call(l.K), l.L),
      about: 'Becomes a vanilla call only if spot first trades down to the barrier.',
      watch: ['Delta is negative before the knock-in, even though it is a call: you need spot to fall first.',
        'Delta flips from negative to positive at the barrier, because the trade becomes a plain call.',
        'Knock-in plus knock-out equals the vanilla.'] },
    { id: 'kiput', group: 'regular', name: 'KI put', long: 'Knock-in put (up-and-in)', tags: 'american regular knockin knock in up and in uip barrier',
      levels: [K0, up(3, 'Knock-in')], legs: l => knockIn(put(l.K), null, l.H),
      about: 'Becomes a vanilla put only if spot first trades up to the barrier.',
      watch: ['Delta is positive before the knock-in, even though it is a put. It flips negative once the put exists.'] },

    // -------------------------------------------------------- reverse barriers
    { id: 'rkocall', group: 'reverse', name: 'RKO call', long: 'Reverse knock-out call (up-and-out)', tags: 'american reverse knockout knock out up and out uoc barrier',
      levels: [K0, up(5, 'Knock-out')], legs: l => [leg(1, call(l.K), null, l.H)],
      about: 'A call that dies if spot trades up to the barrier, exactly where it is worth the most.',
      watch: ['Delta turns negative near the barrier: you hold a call but want spot to stop rising.',
        'Through most of the approach to the barrier you are short gamma and short vega, unlike a vanilla call.',
        'Cut the expiry to see the danger: a large negative delta that vanishes when it knocks out. Desks shift the barrier to manage this.'] },
    { id: 'rkoput', group: 'reverse', name: 'RKO put', long: 'Reverse knock-out put (down-and-out)', tags: 'american reverse knockout knock out down and out dop barrier',
      levels: [K0, dn(-5, 'Knock-out')], legs: l => [leg(1, put(l.K), l.L)],
      about: 'A put that dies if spot trades down to the barrier, exactly where it is worth the most.',
      watch: ['Mirror image of the RKO call: delta turns positive near the barrier, with short gamma and short vega there.'] },
    { id: 'rkicall', group: 'reverse', name: 'RKI call', long: 'Reverse knock-in call (up-and-in)', tags: 'american reverse knockin knock in up and in uic barrier',
      levels: [K0, up(5, 'Knock-in')], legs: l => knockIn(call(l.K), null, l.H),
      about: 'Becomes a vanilla call only if spot first trades up to the barrier, where it is already in the money.',
      watch: ['Delta can go well above 100% approaching the barrier, then falls back to the vanilla delta once it knocks in.',
        'Long gamma and long vega on the way in. It behaves like a one-touch that pays the intrinsic value.'] },
    { id: 'rkiput', group: 'reverse', name: 'RKI put', long: 'Reverse knock-in put (down-and-in)', tags: 'american reverse knockin knock in down and in dip barrier',
      levels: [K0, dn(-5, 'Knock-in')], legs: l => knockIn(put(l.K), l.L),
      about: 'Becomes a vanilla put only if spot first trades down to the barrier, where it is already in the money.',
      watch: ['Mirror image of the RKI call: delta can go below -100% approaching the barrier.'] },

    // ------------------------------------------------------- european barriers
    { id: 'ekocall', group: 'european', name: 'EKO call', long: 'European knock-out call', tags: 'european knockout knock out at expiry eko barrier',
      levels: [K0, up(5, 'Knock-out at expiry')], legs: l => [leg(1, clip(call(l.K), 0, l.H))],
      about: 'A call that is worthless if spot finishes above the barrier. Spot can trade through it before expiry.',
      watch: ['Equals a call spread minus a digital at the barrier, so there is no path dependence.',
        'Same story as the RKO call but smoother, and the Greeks continue beyond the barrier.',
        'All the danger comes right at expiry. Compare it with the RKO call using the overlay.'] },
    { id: 'ekoput', group: 'european', name: 'EKO put', long: 'European knock-out put', tags: 'european knockout knock out at expiry eko barrier',
      levels: [K0, dn(-5, 'Knock-out at expiry')], legs: l => [leg(1, clip(put(l.K), l.L, INF))],
      about: 'A put that is worthless if spot finishes below the barrier. Spot can trade through it before expiry.',
      watch: ['Equals a put spread minus a digital put at the barrier. Mirror image of the EKO call.'] },
    { id: 'ekicall', group: 'european', name: 'EKI call', long: 'European knock-in call', tags: 'european knockin knock in at expiry eki barrier',
      levels: [K0, up(5, 'Knock-in at expiry')], legs: l => [leg(1, clip(call(l.K), l.H, INF))],
      about: 'A call that only pays if spot finishes above the barrier.',
      watch: ['Equals a call struck at the barrier plus a digital for the intrinsic value there.',
        'Delta can go above 100% because of that digital.'] },
    { id: 'ekiput', group: 'european', name: 'EKI put', long: 'European knock-in put', tags: 'european knockin knock in at expiry eki barrier',
      levels: [K0, dn(-5, 'Knock-in at expiry')], legs: l => [leg(1, clip(put(l.K), 0, l.L))],
      about: 'A put that only pays if spot finishes below the barrier.',
      watch: ['Equals a put struck at the barrier plus a digital put for the intrinsic value there.'] },

    // --------------------------------------------------------- double barriers
    { id: 'dkocall', group: 'double', name: 'DKO call', long: 'Double knock-out call', tags: 'american double knockout knock out range barrier',
      levels: [K0, dn(-5), up(5)], legs: l => [leg(1, call(l.K), l.L, l.H)],
      about: 'A call that dies if spot touches either barrier.',
      watch: ['The upper barrier dominates because that is where the intrinsic value is lost. The lower one is a gentle, regular knock-out.',
        'Short vega over most of the range: more vol mostly means more chance of knocking out.'] },
    { id: 'dkoput', group: 'double', name: 'DKO put', long: 'Double knock-out put', tags: 'american double knockout knock out range barrier',
      levels: [K0, dn(-5), up(5)], legs: l => [leg(1, put(l.K), l.L, l.H)],
      about: 'A put that dies if spot touches either barrier.',
      watch: ['Mirror image of the DKO call: the lower barrier is the dangerous one.'] },
    { id: 'dkicall', group: 'double', name: 'DKI call', long: 'Double knock-in call', tags: 'american double knockin knock in range barrier',
      levels: [K0, dn(-5), up(5)], legs: l => knockIn(call(l.K), l.L, l.H),
      about: 'Becomes a vanilla call once spot touches either barrier.',
      watch: ['Vanilla call minus the DKO call. Long gamma and long vega inside the range.'] },
    { id: 'dkiput', group: 'double', name: 'DKI put', long: 'Double knock-in put', tags: 'american double knockin knock in range barrier',
      levels: [K0, dn(-5), up(5)], legs: l => knockIn(put(l.K), l.L, l.H),
      about: 'Becomes a vanilla put once spot touches either barrier.',
      watch: ['Vanilla put minus the DKO put. Long gamma and long vega inside the range.'] },
  ];

  const byId = {};
  for (const p of list) {
    p.unit = p.unit || 'notional';
    p.long = p.long || p.name;
    p.family = groups.find(g => g.id === p.group).family;
    byId[p.id] = p;
  }

  // Resolve % offsets into absolute levels, then legs, on the reference market.
  function build(p, offsets, m) {
    const abs = {};
    for (const l of p.levels) abs[l.key] = m.S0 * (1 + ((offsets && offsets[l.key] != null) ? offsets[l.key] : l.off) / 100);
    return { levels: abs, legs: p.legs(abs, m) };
  }

  // Search: every word typed must match somewhere; name matches rank first.
  function search(q) {
    let words = q.toLowerCase().replace(/[-/]/g, ' ').split(/\s+/).filter(Boolean);
    // "short call" means a call held short, so the side is not part of the product name
    const named = words.filter(w => w !== 'long' && w !== 'short');
    if (named.length) words = named;
    if (!words.length) return [];
    const out = [];
    for (const p of list) {
      const g = groups.find(x => x.id === p.group);
      const name = p.name.toLowerCase().replace(/-/g, ' ');
      const hay = `${name} ${p.long} ${p.tags} ${g.name} ${g.family}`.toLowerCase().replace(/-/g, ' ');
      const tokens = hay.split(/[\s()]+/);
      let score = 0;
      for (const w of words) {
        const s = w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w;
        if (name.split(' ').some(t => t === w || t === s)) score += 4;
        else if (name.split(' ').some(t => t.startsWith(s))) score += 3;
        else if (tokens.some(t => t.startsWith(s)) || (s.length > 1 && name.includes(s))) score += 1;
        else { score = -1; break; }
      }
      if (score > 0) out.push([score, p]);
    }
    return out.sort((a, b) => b[0] - a[0]).map(x => x[1]);
  }

  root.Products = { groups, list, byId, build, search };
})(typeof window !== 'undefined' ? window : globalThis);
