# Supply Chain

Interactive supply chain projects built for my Master of Science in Supply Chain Analytics (CSU San Marcos). Each folder is a standalone static web app deployed to Cloudflare Pages.

| Project | What it is | Live |
| --- | --- | --- |
| [Chokepoint Simulator](chokepoint-simulator/) | A global shipping network model. Close Suez, Panama, Hormuz, Malacca or any of 14 chokepoints and watch cargo reroute, fleets stretch, freight and commodity prices react, and air cargo take up the slack. Includes historical replays, a stress test and a capacity investment optimizer. | https://chokepoint-simulator.pages.dev |
| [Bullwhip Game](bullwhip-game/) | The classic beer distribution game. Play one of four roles against computer teammates, or run experiments on the causes and cures of the bullwhip effect. | https://bullwhip-game.pages.dev |
| [Reorder Planner](reorder-planner/) | A weekly buying tool for a distributor. See what to order, how much and why, with demand forecasts, learned supplier lead times, safety stock and a budget limit. Includes a replay against a simple reorder rule, data quality checks and CSV upload. Runs on a made up company with 500 items. | https://reorder-planner.pages.dev |

## Running locally

All three apps are plain HTML, CSS and JavaScript with no build step.

* **Bullwhip Game** and **Reorder Planner** are each a single `index.html`. Open it in a browser.
* **Chokepoint Simulator** loads its network data with `fetch`, so it needs a web server:

  ```sh
  cd chokepoint-simulator
  python3 -m http.server 8000
  ```

  Then open http://localhost:8000. The UN Comtrade relay in `functions/` only runs on Cloudflare (or under `npx wrangler pages dev .`).

## Deploying

Each folder is its own Cloudflare Pages project, deployed from inside that folder:

```sh
cd chokepoint-simulator && npx wrangler pages deploy . --project-name=chokepoint-simulator --branch=main && cd ..
cd bullwhip-game && npx wrangler pages deploy . --project-name=bullwhip-game --branch=main && cd ..
cd reorder-planner && npx wrangler pages deploy . --project-name=reorder-planner --branch=main && cd ..
```

## Layout

```
Supply Chain/
  README.md               this file
  chokepoint-simulator/   shipping network simulator (see its README)
  bullwhip-game/          beer game and bullwhip experiments (see its README)
  reorder-planner/        inventory reorder planner (single index.html)
```
