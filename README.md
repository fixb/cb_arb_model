# CB Arb Return & Risk Model

Single-page tool for the expected return **over cash** of a delta-hedged convertible-bond book, and its risk. Open `index.html` in a browser: no build, no library (IBM Plex fonts load from Google Fonts; the page works without them).

## What it computes

- **Carry model** (closed form, normal regime): vol edge ½·Γ·(σR² − σI²), re-rating of cheap CBs towards fair vol, credit carry on the debt share net of expected default losses, new-issue discount, Leland rehedging costs, CB bid-ask, stock borrow, CDS and rate hedges, prime-broker spread on the net debit.
- **Monte Carlo** (monthly, seeded): stochastic realised vol, CB implied vol and credit spreads; crises of random severity (cheapening, spread widening, realised-vol spike, haircut increase); Poisson defaults scaled with spreads; fat-tailed idiosyncratic noise; margin calls with forced sales.
- **Views**: key figures, attribution (carry model against Monte Carlo), simulated NAV paths, return distribution, leverage sweep with growth-optimal leverage, breakeven realised vol, scenarios (calm, volatile, technical cheapening, credit wave, Covid-type, GFC-type), realised vol × leverage grid, and a desk P&L view (gamma, theta, coupon, dividends, cash leg) that reconciles with the economic view.

Inputs are stored in the URL hash, so a scenario can be shared as a link; *Export CSV* saves the inputs and every table. The methodology and its limitations are at the bottom of the page.

## Tests

```bash
node --test
```

(Node 18 or later, run from the repository root; no dependencies.)

The tests read the engine straight from `index.html` (the `<script id="engine">` block) and check the accounting identities: funding and coupon counted once, the desk view equal to the economic view, the Monte Carlo mean equal to the closed form when crises and noise are off, attribution summing to the mean return, seeded reproducibility, and scenario shocks staying on their own crisis.
