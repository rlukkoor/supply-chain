# Bullwhip Game

An interactive version of the MIT beer distribution game, the classic simulation of the bullwhip effect. Four companies (retailer, wholesaler, distributor and factory) pass beer down a chain. Each sees only the orders of the company below it, and every order and shipment takes weeks to arrive. A small change in what shoppers buy turns into huge swings at the factory.

Live: https://bullwhip-game.pages.dev

## Two ways to use it

**Play the game.** Pick a role, a length (24 or 36 weeks), the demand pattern and how your computer teammates order. Each week you see the order your customer sent, your stock, unfilled orders and what is still on order, then decide how much to order (or brew, as the factory). Other companies' numbers and all charts stay hidden until the end, like the real game. The debrief reveals what shoppers did, shows how the whole chain swung, and compares your cost with a disciplined ordering rule in your seat facing the same shoppers. Your best cost for each role is saved in your browser.

**Run experiments.** Set the demand pattern (classic step, random, seasonal, one spike, flat), the ordering rule for every company or each one separately, and switch causes and fixes on or off. Results update instantly:

* A headline finding and four key figures: factory swing vs shoppers, biggest factory brew, total chain cost, weeks with empty shelves
* Orders placed each week by every company against shopper demand
* Net stock (stock less unfilled orders) for every company
* How much each company amplifies demand, and cost by company
* A week by week table
* Pin a run to compare against, and replay any run week by week on the board

The "Why the whip cracks" section has a card for each cause with a Try it button that sets up the experiment that shows it.

## The model

Rules follow the classic game: 12 cases in stock to start, steady demand of 4 a week, two-week order delays, two-week shipping delays and a three-week brewing delay at the factory. Holding stock costs $0.50 a case each week and unfilled orders cost $1.00 a case each week. Unfilled orders carry over as backlog.

Each week, in order:

1. Shipments arrive from upstream (the factory receives what it started brewing).
2. Orders arrive from downstream (the retailer gets shopper demand).
3. Each company ships what it can and backlogs the rest.
4. Each company places its order upstream.

Computer players use Sterman's anchoring and adjustment rule:

```
order = max(0, E + α × ((S* − net stock) + β × (E × L − on order)))
```

where `E` is expected demand (exponentially smoothed with weight θ), `S*` is the target stock, `L` is the lead time and "on order" is everything ordered but not yet received.

| Rule | θ | α | β | Behavior |
| --- | --- | --- | --- | --- |
| Typical human | 0.36 | 0.26 | 0.34 | Sterman's 1989 average player. Counts only a third of what is on order |
| Ignores the pipeline | 0.50 | 0.40 | 0 | Reacts fast and forgets what is on the way |
| Textbook base stock | 0.25 | 1 | 1 | Orders up to target every week |
| Disciplined | 0.25 | 0.25 | 1 | Smooths, closes gaps slowly, counts the full pipeline |
| Pass orders through | | | | Orders exactly what it was asked for |

**Causes you can switch on** (Lee, Padmanabhan and Whang, 1997)

* Order batching: each company orders once every four weeks
* Price promotions: every eighth week the retailer buys three weeks' worth
* Shortage gaming: when a supplier falls behind, its customer inflates orders by 60%
* Demand signal processing is always present: each company forecasts from the orders it receives

**Fixes**

* Share point of sale data: everyone forecasts from shopper demand
* Shorter lead times: one week for orders and shipping, two for brewing
* A disciplined ordering rule that counts the full pipeline

The bullwhip measure is the standard deviation of a company's weekly orders divided by the standard deviation of shopper demand.

## Sources

* Lee, Padmanabhan and Whang (1997), [Information Distortion in a Supply Chain: The Bullwhip Effect](https://doi.org/10.1287/mnsc.43.4.546), Management Science 43(4)
* Sterman (1989), [Modeling Managerial Behavior: Misperceptions of Feedback in a Dynamic Decision Making Experiment](https://doi.org/10.1287/mnsc.35.3.321), Management Science 35(3)

## Running and deploying

A single `index.html` with no dependencies besides Google Fonts. Open it in a browser, or deploy:

```sh
npx wrangler pages deploy . --project-name=bullwhip-game --branch=main
```
