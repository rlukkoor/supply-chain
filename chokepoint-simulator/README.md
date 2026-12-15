# Chokepoint Simulator

A global shipping and chokepoint simulator. It maps 93 ports, the world's sea lanes and 14 chokepoints. Close or slow any of them and the model reroutes every trade lane at once, showing the extra distance, days, ships, cost and CO₂. It goes beyond drawing routes: it solves a network equilibrium where canal queues, ship supply and pipeline capacity all push back on route choice.

Live: https://chokepoint-simulator.pages.dev

## What you can do

**The map.** Click a chokepoint to close it, delay it or add a risk premium. Cargo flows are drawn on real sea lanes, with diverted flow in orange. Pipeline and rail bypasses (SUMED, East-West, Habshan to Fujairah, BTC, CPC, the Caspian route, Trans-Alaska, China Europe rail, the US land bridge) show as purple lines you can click. Air cargo corridors and sea-air hubs show as teal arcs with their current rates. Airports and arcs are clickable too.

**Tabs**

| Tab | What it shows |
| --- | --- |
| Voyage | Plan one voyage: origin, destination, ship class, speed, cargo type and how full the ship is. You get the route, an itinerary for multimodal trips (ship, pipeline, rail, ship switching), cost breakdown, open corridors (click one to pin it), overland options and how air or sea-air compare. |
| Network | Everything at once: tonne-miles, extra ships, added cost, CO₂, stranded cargo, the fleet and charter market, bypass use, shift to air, and all model settings. |
| Stress test | Closes every chokepoint, then every pair, and ranks them by cost and stranded cargo. Separates pairs that trap cargo from pairs that compound cost. |
| Invest | Picks the best portfolio of resilience projects (bigger pipelines, a bigger Suez Canal, Panama's Rio Indio reservoir, more ships) within a budget, weighting each disruption by its chance a year and length. |
| Prices | Commodity price effects (Brent, LNG, iron ore, grain and more) from lost supply and longer voyages, plus container and air freight. |
| History | Replays real events week by week: the Ever Given, the Panama drought, the Red Sea crisis and the 2026 Hormuz closure. |
| Timeline | Day by day queues when a chokepoint closes and reopens, with each ship choosing to wait or reroute. |
| Exposure | Which chokepoints a country's imports depend on, from modeled flows or live UN Comtrade data. |
| Method | How the model works, its calibration checks, every assumption and its sources. |

## How the model works

1. **Network.** The Eurostat MARNET sea lane network (via the `searoute` package) is contracted to about 6,500 nodes and 12,800 edges. Each chokepoint is a gate line across the strait or canal. Distances match published sea distances within about 2%.
2. **Routing.** Dijkstra on generalized cost: days × (charter + fuel) plus tolls, risk premiums and queue time. Fuel burn scales with the cube of speed. Size limits keep ships out of passages they can't fit (a laden VLCC can't use Suez or the Turkish Straits, for example).
3. **Assignment.** 43 trade lanes (containers, crude, LNG, iron ore, coal, grain) are assigned by the method of successive averages. Canal queues follow a BPR style curve, so congestion feeds back into routing.
4. **Fleet and charter market.** Each ship market has a share of spare ships. Rerouting ties up ships and charter rates rise as the market fills, calibrated so a Red Sea closure lifts container charter rates about 1.5× and crude tanker rates about 1.25×, in line with 2024.
5. **Bypasses.** Pipelines and rail lines have capacity limits with a scarcity price and a hard cap. Routes can chain up to two of them with ship switching at each terminal.
6. **Air.** Four air corridors use Freightos rates. A logit choice between sea, air and sea-air through Dubai, Colombo or Singapore responds to slower or dearer sea routes, and air rates rise against limited capacity.
7. **Prices.** Price change ≈ share of supply lost ÷ demand elasticity, calibrated to the 2026 Hormuz closure.

## Data and sources

* Sea lanes: Eurostat MARNET via [searoute](https://github.com/genthalili/searoute-py) (Apache 2.0)
* Coastlines: Natural Earth via [world-atlas](https://github.com/topojson/world-atlas)
* Live chokepoint transits: [IMF PortWatch](https://portwatch.imf.org/)
* Country imports: [UN Comtrade](https://comtradeplus.un.org/), through a small caching relay (`functions/api/comtrade.js`)
* Air rates: Freightos Air Index; sea-air growth: WorldACD
* Pipeline volumes and capacities: EIA, IEA, operator and press figures, cited in the Method tab

Lane volumes, costs and capacities are reasonable round numbers with sources where available. Read results as relative strain, not world totals.

## Files

```
index.html               page shell and loader
app.js                   interface: map, tabs and charts
engine.js                data model, routing and network assignment
worker.js                runs network solves in a background Web Worker
data/graph.json          the contracted sea lane network, ports and gates
data/land-110m.json      light coastline, loaded first
data/land-50m.json       detailed coastline, loaded on first zoom
functions/api/comtrade.js  Cloudflare Pages Function relaying UN Comtrade (cached a day)
favicon.ico, favicon.svg, apple-touch-icon.png
```

Heavy solves run in a Web Worker so the page stays responsive. If workers are unavailable it falls back to running on the page.

## Running and deploying

No build step. Serve the folder over HTTP (`python3 -m http.server 8000`) since the data loads with `fetch`; opening `index.html` straight from disk won't work. The Comtrade relay only runs on Cloudflare or under `npx wrangler pages dev .`.

```sh
npx wrangler pages deploy . --project-name=chokepoint-simulator --branch=main
```

Libraries: d3 7.9.0 and topojson client 3.0.2 from cdnjs.
