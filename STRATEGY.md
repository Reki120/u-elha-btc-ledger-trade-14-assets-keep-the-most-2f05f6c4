# Strategy

The score is the final BTC times one minus the worst drawdown of the equity curve, so this bot is
built to keep BTC first and grow it second: trade rarely, only with the trend, and cut losses early.

## Accounting

The bot mirrors the ledger in exact BigInt pBTC: the BTC balance, each position's quantity, and every
asset's latest close. An order decided on an asset's candle line fills at the open of that asset's
next candle; the bot applies the fill when that line arrives, with the 0.3% fee and the same floor
rules (buy quantity from the spend after the fee, sell proceeds from the quantity at the open after
the fee). Total holdings E — the BTC balance plus positions at their latest closes — is computed from
that mirror, and a buy whose spend would exceed the BTC balance less buys still waiting to fill is
never sent, so the replay accepts what the bot sends.

## Entries

Per asset, on its candle line, with at least 72 closes of history:

- the fast EMA (16) of the log close is above the slow EMA (64),
- the close itself is above the slow EMA, and
- the 24-candle momentum (log close now minus 24 candles ago) exceeds 1.5%.

All three must hold. The buy is sized to about 32% of total holdings for that asset, with total
invested exposure capped at 90% of holdings; the percent sent is a whole number from 20 to 100.

## Exits

A position is sold whole (sell 100, which always closes it) when any of these fires:

- the close falls more than 2.8% below the highest close since entry (trailing stop),
- the fast EMA crosses under the slow EMA, or
- the portfolio drawdown from its equity peak reaches 5% (the brake).

After a stop-out the asset cools down for 12 lines before it can be bought again. When the brake
fires, new entries pause for 64 lines. Positions still open at the end are sold by the replay's
closing sale, so the bot does not force an exit on the last steps.

## Why these rules

Every trade pays 0.3% and the drawdown multiplies the final BTC, so churn is doubly punished: the
kit's one-candle momentum baseline makes 440 trades on the practice window and scores 0.62. This bot
made 9 trades there, kept its worst drawdown at 1.7%, and scored 1.026. The parameters sit in a flat
neighbourhood — nearby thresholds, stops and sizes score within about a point of each other — and on
a mirrored, falling version of the practice data the bot loses only about 5% of score with a 2.4%
drawdown, because the trend filter keeps it in BTC while prices fall.
