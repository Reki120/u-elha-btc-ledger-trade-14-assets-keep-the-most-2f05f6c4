# BTC Ledger: trend entries with a drawdown brake

A bot for the make.fun bounty "BTC Ledger: Trade 14 Assets, Keep the Most BTC". It trades ETH, SOL
and RAY against BTC on 15-minute candles, starting from 1 BTC of paper money. The score is the final
BTC times one minus the worst drawdown, so the bot's first job is to keep the BTC: it trades rarely,
only on a confirmed uptrend, and cuts losses early. STRATEGY.md explains the decisions in full.

On the practice window (2026-12-01 to 2026-12-04) it finished with 1.043928 BTC, a worst drawdown of
1.725% and a score of 1.025919 BTC from 9 filled trades, against the hold baseline's 1.000000 (no
trades, not prize-eligible) and the momentum baseline's 0.620892.

Run it with Node 22: `node main.ts` reads candle lines on stdin and answers one decision per line.

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Reki120/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Reki120/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
