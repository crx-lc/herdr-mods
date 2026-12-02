# Quotr

A stock and crypto watchlist docked beside your agents. Every ticker shows its logo, price, signed change and today's line, with a flash when the price moves. A clock line gives New York's date and time and the US regular session's next open or close with a countdown. Click a ticker for its dialog: 1D, 1W, 1M and 1Y charts with a hover readout, pre-market and after-hours for US stocks, and the logo's source. Based on [Pulse](https://github.com/fatwang2/Pulse) by fatwang2 (MIT).

![Quotr](preview.png)

## What you see

A panel 410px wide by default (designed down to 350; the content stops growing at 460 and a wider panel leaves the rest empty) in the theme's `chrome` background with `foreground` text at 12.5px. The brand blue is `#6AB0FF` on dark themes and `#1066C6` on light ones (`settings().dark`). Top to bottom:

- **Header**, 12px padding: the logo (`icon.svg`, 18px, radius 5), `Quotr` (13.5px semibold, brand blue), `11 tickers` (11px `dim`, truncates), then small outlined buttons on the right: **Reorder** (with two or more tickers; reads **Done** while reordering), **Refresh** and **Pause** (22px high, 8px horizontal padding, radius 5, `border` outline, 11px `muted`; hover fills `hover`). Pause reads **Resume** while paused. When the line doesn't fit (`layoutHeader`): 5px button padding and 4px gaps; then without the word `Quotr`; then the buttons wrap to a second line.
- **Market clock**, one 11.5px line: `NY` and the time semibold, New York's weekday and date between them in `muted` (`NY Tue Nov 17 14:20`); the session word (`Open` in `done`; `Pre-market` or `After-hours` in `working`; `Closed`, `Weekend`, `Holiday` or `Regular closed` in `dim`); right-aligned, the next event in `muted` and its countdown in `foreground` (`Closes 16:00 · 1h 39m`, `Opens Mon 09:30 · 2d 16h`, `Early close 13:00 · 1h 00m`). Without a usable schedule: the date and time, then `Loading schedule…` or `Market schedule unavailable`, and no countdown. When narrow, the event text truncates first; the countdown stays. Narrower (`layoutClock`, on the clock's own measured width): the date moves into the tooltip; then two lines, the time and phase over the event and countdown.
- **Status line**: a 6px dot and 11.5px text in one color: `Auto-refresh every 60s` (`done`), `Refreshing quotes…` (`working`, the dot pulsing 0.35 to 1 over 1.2s), `Auto-refresh paused` (`blocked`).
- **Add field**, 10px below: a 30px input, radius 6, `background` fill, `input` border (brand blue while focused), placeholder `Add a ticker: AAPL, 0700.HK, BTC/USDT`. Under it, one short line when there is something to say: an error (`ansi1`), the last edit's notice (`dim`), or a Yahoo rate-limit note (`blocked`).
- **Watchlist**, the rest of the height, scrolling. One row per ticker in saved order, 12px left padding, 7px vertical, `hover` background on hover:
  - a 31.5px logo tile (round for crypto, radius 7 for stocks): the cached logo over a monogram (the first letter in a `raised` tile), which shows alone when there is no logo. A logo with transparency sits on a white backdrop (a bare vector glyph inset, a raster icon full size);
  - the ticker (semibold, never cut: the row's width budget keeps it whole; `truncate` stays only as a guard against a wider font) over the instrument name in 11px `dim`, with `As of Oct 31`, `Delay 15m` and `Updated 13:05` joined by ` · ` when they apply;
  - a 56×22 chart, a small 1D chart: a faint fill (the change color at 16%) under a 1.25px line in the row's change color (`ansi2`, `ansi1`, `dim` without a reference), and a 1px dashed (2/2) `muted` line across the box at the reference the row's percentage uses (`sparkReference` on `shownQuote`): a stock's previous regular close (from the next day's first pre-market trade, the session's own close), a pair's Binance 24h open. The line spans y 2..20 and x 1..55; the reference is in the vertical scale, which spans at least 1% of the reference. Stocks draw the latest regular session (Yahoo's `tradingPeriods` for the bars' day, else `currentTradingPeriod.regular`, else the bars' own span) by time; pairs Binance's `openTime` to `closeTime`, bars before it left out. Drawn prices are observed only, each at its own time: the first bar's open at its start, each finished bar's close at its end (5 minutes for stocks, 15 for pairs; a bar still forming at the quote's time is left out) and the displayed quote, which always ends the line. Consecutive prices are always joined, one stroke and one fill: a stretch with no trade is a straight segment, not a blank (the owner's choice). No data, no line; one price, a 2px dot; a stale or failed quote dims the box to 50%. A one-line `tooltip`: `Regular 09:30–13:12 EST · vs prev close 354.07 USD` (`vs close` once the reference is the session's own close), `Last 24h · vs 60,115.22 USDT 24h ago` or `No bars yet · …`. The row's price and change are the stock's latest trade, pre-market and after hours included, against that reference (`yahooTrail`, `shownQuote`), shown only once it differs from the regular close, with an 11px icon left of the price (`sunrise.svg` for pre-market in `ansi4`, `moon.svg` for after hours in `ansi5`, Quotr's own stroke icons) whose one-line `tooltip` is `extendedNote` (`After-hours trade 80.72 USD at 16:31 EST · +4.09% vs prev close 77.55 USD · close 79.96 USD (+3.11%)`); ticks follow the shown price; the dialog gets the stored regular quote. In reorder mode, four 14px arrows instead (`⇈ ↑ ↓ ⇊`), dimmed where they can't move;
  - right-aligned in a 108px column (narrower when the panel is tight, shared by the rows that fit it so their charts line up; a row with a longer price takes a wider one of its own): the price with its currency and under it the signed change (`ansi2` gains, `ansi1` losses, `dim` unknown). One slot left of the price: a 5px `working` dot pulsing while that row refreshes, otherwise, after a quote that moved, a 9px `▲` or `▼` until the next quote; a tint behind the price (32% opacity) fades over 1.6s. The chart sits 5px after the identity and 10px before this column;
  - a `dim` `×` that removes the ticker;
  - after a failed refresh, an 11px `blocked` line: `Stale · last updated 13:05 · <reason>`. Before any quote the price reads `Waiting…` (`Not fetched` while paused).
  - **Narrow rows** (`layoutRows`, per row, from estimated text widths): a row that doesn't fit gives up its chart, then its logo, then moves the price and change under the symbol (right-aligned; when even that is too wide, the price's number and currency take a line each, `split`). While reordering, the arrows stay on the symbol's line and the logo goes first. At 350 every row keeps everything, `BTC/USDT` at `109,565.51 USDT` included; only an eight-decimal or nine-digit price (`0.00001234 USDT`, `134,567,890.00 KRW`) needs a few px more for its chart.
- **Footer**, a `border` line above, 10.5px: the sources in `dim` (`Yahoo Finance · Binance Spot · Stocks: change since the last close, extended hours included, exchange delays vary · Crypto: 24h change`), then one brand-blue link per logo source on screen with its count (`7 logos by AllInvestView ↗`, `4 logos by Elbstream ↗`).

**Detail dialog**, 440px wide, 18px padding, 14px between parts:

- a 49px logo, the ticker (16px semibold) over its name (11.5px `dim`); a 22px outlined pill with a dot and the session (`Market open`, `Pre-market`, `After hours`, `Market closed`, `Trades 24h`); a `dim` `×`.
- the price at 26px semibold, the change at 13px in its color, and what the change is (`day change vs prev close`, `24h change`).
- for a US stock with extended hours: the latest pre-market or after-hours price, its time and its change against the regular close; a note instead when that data is stale, missing or inconsistent.
- range tabs `1D 1W 1M 1Y` (22px, the selected one on `selected`).
- a 140px chart: the line at 2px over a 16% fill, the dashed previous close; on 1D with extended hours, shaded pre-market and after-hours bands with a legend. Hovering shows a vertical rule and the nearest real point's date, time, zone, price and session.
- stats: Open, High, Low, Prev close and Volume on 1D (a pair: 24h open, high, low and 24h volume), five equal columns; Volume only when `cleanVolume` accepts it (a finite number above zero): Yahoo `regularMarketVolume` in shares, Binance `quoteVolume` with the quote currency, short form by hand (`formatVolume`: `950`, `12.3K`, `267.8M`, `1.48B USDT`); under the 1D Volume value, a 10.5px `dim` line `1.4× avg` (`relvolume.js` `relativeVolume`, tooltip with the day, the number of full days and their average) only when the dialog's cached 1M period allows it: a stock's regular session, only from a quote fetched after its close plus the delay, against the month's earlier sessions whose exchange date had ended when the month was fetched; a pair's full 24h window against the UTC days whose last 4-hour kline had closed when the month was fetched, at least 10 full days, every volume trusted; on other ranges the period's change, high, low, volume (only when `history.volumes`: Yahoo daily bars or Binance klines `[7]`, every bar with its own volume; the sum of the bars shown) and session count; under such a chart a 22px volume strip (`volumeStrip`: one `add_polygon` per bar from zero, centred on the line's points, `muted` at 35%, the hovered bar at 90%), and `Vol …` in the hover readout; a stock's 1W instead gets one bar per trading day spanning that day's points, from a second daily-bar request (`yahooDailyUrl`, `HistoryStore.loadDayVolumes`) made after the line is shown, raced against `cx.timer.after` (10s), tried once per fetched period, attached only when every day shown has a volume (`attachDayVolumes`), readout `Vol (day) …`, with notes when a period is partial.
- `As of 15:04 · Delay 15m · Yahoo Finance · regular session` in 11px `dim`.
- the logo line: `Logo by AllInvestView ↗` (brand blue) and, when more than one source can show the ticker, a small outlined **Change** button; at the right end of the same line, 10.5px `dim`, the installed version `Quotr 1.0.6 (1d42372)` (tooltip: the full commit and the install time), or `Quotr dev` in a copy with no stamp.

**Band**: under 72px tall (docked top or bottom), one row: the 14px logo and `Quotr`, the clock shortened (`NY 14:20 Open closes 1h 39m`), `Paused` if paused, then each ticker as a 13px monogram, `AAPL 230.10 +1.23%`, 14px apart, clipped at the right edge.

## How it behaves

- Agent status plays no part.
- **First run**: with nothing saved, `AAPL`, `NVDA`, `^GSPC` and `BTC/USDT`. An emptied list stays empty. A watchlist and logo choices saved by Pulse (`pulse.watchlist.v1`, `pulse.logos.v1`) are copied once.
- **Adding and removing**: as in Pulse. Enter adds a Yahoo symbol or a Binance pair written `BASE/QUOTE`, upper-cased and checked; `×` removes at once.
- **Reorder**: the button swaps the sparklines for arrows (top, up, down, bottom); the order saves with the watchlist. Rows don't open dialogs while reordering.
- **Refreshing**: a round right after any edit, then every 60 seconds. Binance and Yahoo run side by side; Yahoo at most two requests at a time, starts at least 500ms apart. Last values stay on screen during a round. A Yahoo 429 holds stock requests for 60 seconds, doubling to 15 minutes; crypto continues.
- **Restart**: the last quotes are restored from `localStorage` and shown, marked `Updated HH:MM` when old, until fresh ones arrive.
- **Ticks**: a quote whose price differs from the previous one flashes green or red and keeps its arrow until the next quote.
- **Clock**: redraws alone once a minute, every second in the last minute before an open or close, on its own timer. The schedule is requested on start, on a New York date change and every 3 hours, one request at a time; failures retry after 30s, 2, 5, 15, then 30 minutes. A schedule older than 24 hours, or one whose next open has passed, shows as unavailable.
- **Logos**: at the start of each round, logos not yet cached download beside the quotes, one per symbol; a present logo is never fetched again automatically. **Refresh** re-downloads them one at a time, skipping any fetched within the last minute. A failed download keeps the previous file and waits 6 hours (55 seconds when there was no answer at all).
- **Change** (dialog): cycles the ticker through the logo sources that can show it, saves the choice for that ticker and downloads the new logo at once.
- **Links**: the attribution links open in the system's browser.
- **Dialog ranges**: 1W, 1M and 1Y load on first selection and are kept in memory (5 minutes and up); extended hours are requested only for stocks Yahoo says have them.
- **Copies** and **Pause / Resume**: as in Pulse; an edit in one copy shows in the others at once.
- **Commands**: `quotr.refresh` and `quotr.pause`, through `nextCommand()`. No keys bound by default.

## Built from

- **One mod**, `mods/quotr/`, no layout. `mod.json`: `{ "place": "right", "size": 410, "title": "Quotr" }` (Herdr applies it only when it first docks the mod; after that the layout keeps the person's width). As a pane: `pane.split {direction: "right", mod: "quotr"}`.
- `main.js`, with `charts.js`, `logoview.js` and `dialog.js` (methods joined to the one view class) and `context.js` (what they share on Herdr's side: storage keys, the logo cache's host, the history store, the link opener): the view (`gpui-kit` `View`, `div`, `image`, `PathBuilder`, `Background`, `window.paint_path`; `gpui-base` `h_flex`, `v_flex`, `InputState`, `Input`), panel or band by `on_size_change`. The dialog is the same mod: `openOverlay({ mod: "quotr", kind: "dialog", width: 440, props: { detail } })`.
- Modules with no Herdr imports, so `node --test` runs them, with Herdr's APIs passed in:
  - `quotes.js`, `watchlist.js`: Pulse's symbol rules, decoding, formatting and refresh loop, extended with per-point times, bounded concurrency, `move`, `restore` and per-row in-flight state.
  - `sparkline.js`: the row chart's geometry (observed prices, time window, reference, scale) and its one-line hover; `charts.js` draws it through `watchlistChart` with percent-string coordinates of the 56×22 box, beside the dialog's unchanged `chart`.
  - `history.js` (1W / 1M / 1Y series and period stats), `readout.js` (nearest point, time-zone text), `extended.js` (pre-market and after-hours from Yahoo, session bands), `ticks.js` (which prices moved).
  - `logosource.js`: logo source adapters `{ id, name, attribution, lookup(symbol), imageUrl?(symbol, host) }`, tried in order. AllInvestView: its search API maps a symbol to a company domain, the image is `cdn.tickerlogos.com/<domain>`; a pair searches `BASE-USD`. Elbstream: `api.elbstream.com/logos/crypto/<BASE>` or `/symbol/<SYMBOL>`. Indices and FX/futures: no request. AllInvestView is the default for every ticker; Elbstream shows only for a ticker switched to it with Change. Small correction tables fix known mismatches.
  - `logocache.js`, `svgcheck.js`: the cache index (`.cache/logos/index.json`), file checks (HTTP 200, the bytes really PNG, JPEG or SVG, 300 KB cap), versioned file names, the draw style per file.
  - `marketclock.js`: New York time from the US daylight-saving rule (no `Intl` in Herdr's runtime), parsing and checking Nasdaq's answer, the session phase, countdown text, when to redraw and when to fetch.
  - `marketfeed.js`: loading that schedule: fetch first, curl second, each against a deadline, one request at a time, the last good schedule kept through failures.
  - `opener.js`: the opener per platform and URL checks.
  - `relvolume.js`: relative volume from a loaded 1M period, full days only (`relativeVolume`, `formatRatio`).
  - `widths.js`: the three widths (`WIDTHS` 350 / 410 / 460), `designWidth` (on_size_change's window px divided by `settings().zoom`), `textWidth` (per-character em widths of Herdr's default UI font, measured on Windows and rounded up), and the fit rules `layoutRows`, `layoutHeader`, `layoutClock` and `priceAtoms`.
- `clockview.js`: the clock as a retained nested view (`cx.new(MarketClock, { band })`, one per layout), its own `cx.spawn` loop with `cx.sleep`; it hands `marketfeed.js` Herdr's `fetch`, `exec` and a deadline from `cx.timer.after`.
- `assetlogo.js`: the monogram. `icon.svg`: Quotr's own icon.
- `stamp.json` (not in the repository): the installed version, plain JSON `{ name, version, commit, short, digest, installedAt }`, written by the repository's `scripts/sync.mjs install`. Never imported: `context.js` keeps one `InstalledVersion` (`installed.js`, no Herdr imports) that reads `<appHome>/mods/quotr/stamp.json` with `readTextFile`, and `parseStamp` takes only JSON under 4096 characters with a `X.Y.Z` version and a hex commit; anything else, a failed read or no answer within 2s (`cx.timer.after`) reads as `dev`. The dialog's `init` starts the read once (`loadVersion`: await, then `cx.notify()`); until it answers the footer shows the credit alone.
- **Storage**: `shared("quotr.watchlist.v1")` (`{ version: 1, symbols, paused }`), `shared("quotr.logos.v1")` (`{ SYMBOL: source id }`), `shared("quotr.logos.rev")`; `localStorage` `quotr.quotes.v1` (last quotes) and `quotr.market.v1` (the schedule); logo files under `mods/quotr/.cache/logos/` (a hidden folder, so writing there doesn't reload the mod).
- **Network**, GETs with `User-Agent: Herdr-Quotr/1.0`:
  - `query1.finance.yahoo.com/v8/finance/chart/<symbol>`: quotes and the row's line (`interval=5m&range=2d&includePrePost=true`), the dialog's extended hours (the same, cached separately), history (and, for a stock's 1W, the same week in daily bars for its day volumes);
  - `data-api.binance.vision/api/v3/ticker/24hr` and `/klines`;
  - `api.nasdaq.com/api/market-info`: `isBusinessDay`, `openRaw`, `closeRaw`, `pmOpenRaw`, `ahCloseRaw`, `nextTradeDate`;
  - `www.allinvestview.com/api/logo-search/?q=`, `cdn.tickerlogos.com/<domain>`, `api.elbstream.com/logos/...`.
- **Programs**: `curl` (logo downloads, https only, size and time capped; a `file://` copy inside the cache; the schedule when `fetch` fails), and one opener on a link click: `open` (macOS), `rundll32 url.dll,FileProtocolHandler` (Windows), `xdg-open` then `gio open` (Linux). Never through a shell.
- Herdr functions: `theme`, `settings`, `shared`, `setShared`, `nextCommand`, `props`, `openOverlay`, `closeOverlay`, `exec`, `appHome`, `checking`, `window` (for `platform`), `fs/promises` inside the mod's `.cache/`.

## Watch out

- The mod reaches the network (Yahoo Finance, Binance, Nasdaq, AllInvestView and its CDN, Elbstream), runs `curl` and a URL opener, and writes logo files inside its own `.cache/` folder.
- Check each source's terms before relying on it. Both logo sources ask for a visible attribution link wherever their logos show; keep the footer and dialog links, and store logos unmodified.
- Yahoo's chart endpoint and Nasdaq's market-info are unofficial. Check Nasdaq's answer strictly and never show a countdown from a schedule that is missing, old or used up. The next day's open is taken as 09:30 ET.
- `herdr-app check` blocks network access, so it can't show whether a request works; a request can also hang. Race requests against `cx.timer.after`, not `cx.sleep`, and cap how long "loading" can show.
- `herdr-app check` also has no window: `window()` returns null there, so fall back to `process.platform`.
- Herdr's `image()` takes local paths only, and `fs.writeFile` wrote empty files for binary data: download with `curl -o`, then check the bytes before showing a file.
- Saving any non-hidden file in the mod folder reloads the mod and clears its memory; keep runtime files in a hidden folder.
- On Linux `open` can be an unrelated program: choose the opener by platform, don't fall through from `open`.
- No `Intl` or time-zone data in Herdr's QuickJS: format numbers, dates and New York time by hand.
- `window` in a view is GPUI's drawing global; import Herdr's `window()` under another name.
- A nested view entity can be mounted once per render: the panel and the band each need their own clock.
- Each shown copy runs its own refresh loop. One copy is the intended setup.
- The clock describes US market sessions only, not every ticker's own exchange.
- Herdr enforces no width on a mod's pane: the person can drag it to any width. Fit the content instead, and never resize the pane or write the layout. `on_size_change` reports window px: divide by `settings().zoom` before comparing with the px you write.
- A mod can't measure text before drawing it. The fit rules use estimated widths; keep them a little wide (never narrow) and check them against a native capture when the font or the row changes.

## Done when

- `herdr-app check mods/quotr` passes and `npm test` in the repository passes.
- A fresh install shows `AAPL`, `NVDA`, `^GSPC` and `BTC/USDT` with prices, sparklines and logos within a few seconds.
- The clock line shows New York's date and time and, within seconds, the session and a countdown; with the network off it shows the time and `Market schedule unavailable`.
- Clicking a stock opens its dialog; `1W`, `1M` and `1Y` load; hovering the chart shows a point's time and price.
- **Change** in a dialog switches the logo's source and the panel's footer counts follow.
- Reorder moves a row and the order survives a restart; so do the watchlist, the paused state and logo choices.
- Clicking an attribution link opens the browser on Windows, macOS and Linux.
- Resizing the block below 72px shows the one-line band.
- At 350, 410 and 460 px every row shows its logo, chart, price and change and nothing is cut except the second line; at 300 the charts give way row by row, long prices first; above 460 the content stays 460 wide. A first dock asks for 410; a width the person set survives a restart.
