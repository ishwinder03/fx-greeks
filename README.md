# FX Greeks

Greek profiles for FX vanillas and exotics, all on one page. For each product you see value, delta, gamma, vega, vanna and volga against spot.

![All Greeks view](docs/screenshot.jpg)

## Run it

```bash
git clone https://github.com/ishwinder03/fx-greeks.git
```

Then open `index.html` in any modern browser. There is nothing to install, no build step, and it works offline.

## Using it

- **All Greeks**: one row per product, one column per Greek. Filter by section, or tick Compact to fit more on screen.
- **One Greek**: pick a Greek and compare its shape across every product.
- **Click a product** for large charts, strike and barrier sliders, a spot ladder, and notes on what to look for.
- **Overlay** (on a product page): time passing, different vols, or a second product, e.g. RKO call against EKO call.
- **Search**: press `/`, type `rko`, `one touch`, `short strangle`, `digi`… and press Enter.
- Hover any chart to read every Greek of that product at the same spot.
- Vol, expiry, spot and rates at the top apply everywhere. Drag expiry down to watch barrier and pin risk build up.

Blue shading is positive, red is negative. Dotted lines are strikes, dashed lines are barriers.

## Products

| Section | Products |
|---|---|
| Vanillas | Call, put, straddle, strangle, risk reversal, butterfly, call spread, put spread, seagull |
| Touches | One-touch up/down, no-touch up/down, double no-touch, double one-touch |
| Digitals | Digital call, digital put, digital range |
| Regular barriers | KO and KI, call and put (American, barrier out of the money) |
| Reverse barriers | RKO and RKI, call and put (American, barrier in the money) |
| European barriers | EKO and EKI, call and put (barrier in the money, checked at expiry only) |
| Double barriers | DKO and DKI, call and put (American) |

## Units

Everything is a % of notional. For vanillas and barriers the notional is in base currency. For digitals and touches it is the cash payout in quote currency, paid at expiry.

| Greek | Meaning |
|---|---|
| Delta | Spot-equivalent exposure |
| Gamma | Change in delta per 1% move in spot |
| Vega | Change in value per 1 vol |
| Vanna | Change in delta per 1 vol |
| Volga | Change in vega per 1 vol |

Delta is plain spot delta and is not premium-adjusted.

## Model and limits

Garman-Kohlhagen: one flat vol, constant rates, continuously monitored barriers. Prices are closed form, and Greeks are finite differences of those prices.

There is no smile, so exotic values will not match desk marks, which come from vanna-volga or local-stochastic vol models. Use this for the shapes, not for pricing.

The butterfly is weighted to be vega-neutral at spot. All default strikes and barriers are illustrative.

## Tests

Open `tests/index.html`. It checks vanilla Greeks against the textbook formulas, the path-dependent products against a separate Crank-Nicolson PDE solver, and in/out parity.

## Code

- `js/pricing.js`: pricing and Greeks
- `js/products.js`: product definitions, notes and search. Add a product here and it appears everywhere.
- `js/charts.js`: sampling and drawing
- `js/app.js`: views and controls
