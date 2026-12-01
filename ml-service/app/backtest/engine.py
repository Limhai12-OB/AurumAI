"""Candle-by-candle backtest simulator for XAUUSD.

Execution model (all stated so results can be audited, none of it tuned):

* A signal from the close of candle i is executed at the OPEN of candle i+1.
* One position at a time. An opposite signal closes the position at that open and reverses.
* Stop distance = ``stop_atr_multiple`` × ATR(14) of the signal candle; target = ``reward_risk`` ×
  the stop distance. Both are measured from the entry fill.
* Inside a candle the stop is checked before the target, so when both were touched the trade is
  booked as a loss. If a candle opens beyond the stop, the exit is that (worse) open. A target is
  filled at the target price, never better.
* Costs: candle prices are treated as mid prices. Every fill pays half the spread plus slippage,
  and commission is charged per lot per side.
* Size = risk% of current equity ÷ (stop distance × 100 oz per lot). Lots are fractional; there is
  no margin or leverage model.
* Optional time stop after ``max_holding_candles`` candles, at that candle's close.
* A position still open on the last candle is closed at its close and flagged.

It measures what these mechanical rules would have done on the stored candles. It ignores
liquidity, requotes, swaps/financing and real spread variation, so it is an optimistic bound.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from app.features import indicators as ind

OUNCES_PER_LOT = 100
ATR_PERIOD = 14
MAX_CURVE_POINTS = 400
MAX_TRADES_RETURNED = 1000


@dataclass
class ExecutionConfig:
    starting_balance: float = 10_000.0
    risk_percent: float = 1.0
    stop_atr_multiple: float = 1.5
    reward_risk: float = 2.0
    spread: float = 0.30            # USD per ounce, full bid/ask spread
    slippage: float = 0.05          # USD per ounce, per fill
    commission_per_lot: float = 0.0  # USD per lot, per side
    direction: str = "both"         # both | long | short
    max_holding_candles: int | None = None


def _fill(price: float, side: int, opening: bool, config: ExecutionConfig) -> float:
    """Price actually obtained: buying pays up, selling receives less."""
    buying = (side == 1) == opening
    cost = config.spread / 2 + config.slippage
    return price + cost if buying else price - cost


def simulate(candles: pd.DataFrame, signals: np.ndarray, config: ExecutionConfig, first_index: int = 0) -> dict:
    """Runs the simulation over ``candles[first_index:]``. Candles before ``first_index`` only
    provide indicator warm-up; no trade is opened and no equity is recorded there."""
    time = candles["time"].to_numpy()
    o, h, l, c = (candles[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close"))
    atr = ind.atr(h, l, c, ATR_PERIOD)
    n = len(c)

    equity = config.starting_balance
    position: dict | None = None
    trades: list[dict] = []
    curve_time, curve_equity = [], []
    skipped_no_atr = 0
    total_costs = 0.0
    candles_in_market = 0

    def close_position(index: int, price: float, reason: str) -> None:
        nonlocal equity, position, total_costs
        side, lots = position["side"], position["lots"]
        exit_fill = _fill(price, side, opening=False, config=config)
        commission = config.commission_per_lot * lots * 2
        pnl = side * (exit_fill - position["entry_fill"]) * OUNCES_PER_LOT * lots - commission
        total_costs += (config.spread + 2 * config.slippage) * OUNCES_PER_LOT * lots + commission
        equity += pnl
        trades.append({
            "id": len(trades) + 1,
            "direction": "LONG" if side == 1 else "SHORT",
            "entry_time": pd.Timestamp(time[position["entry_index"]]).isoformat(),
            "exit_time": pd.Timestamp(time[index]).isoformat(),
            "entry_price": round(position["entry_fill"], 2),
            "exit_price": round(exit_fill, 2),
            "stop_price": round(position["stop"], 2),
            "target_price": round(position["target"], 2),
            "lots": round(lots, 4),
            "pnl": round(pnl, 2),
            "r_multiple": round(pnl / position["risk_amount"], 3),
            "holding_candles": index - position["entry_index"] + 1,
            "exit_reason": reason,
            "balance": round(equity, 2),
        })
        position = None

    for i in range(max(first_index, 1), n):
        signal = int(signals[i - 1])

        # 1. Act on the previous candle's signal at this candle's open. An opposite signal always
        #    closes the position; whether a new one is opened depends on the allowed direction.
        if signal != 0 and position is not None and position["side"] != signal:
            close_position(i, o[i], "opposite signal")
        allowed = signal != 0 and (config.direction == "both" or (config.direction == "long") == (signal == 1))
        if allowed and position is None and equity > 0:
            stop_distance = config.stop_atr_multiple * atr[i - 1]
            if not np.isfinite(stop_distance) or stop_distance <= 0:
                skipped_no_atr += 1
            else:
                entry_fill = _fill(o[i], signal, opening=True, config=config)
                risk_amount = equity * config.risk_percent / 100
                position = {
                    "side": signal, "entry_index": i, "entry_fill": entry_fill,
                    "stop": entry_fill - signal * stop_distance,
                    "target": entry_fill + signal * stop_distance * config.reward_risk,
                    "lots": risk_amount / (stop_distance * OUNCES_PER_LOT), "risk_amount": risk_amount,
                }

        # 2. Stop and target inside this candle (stop first: the conservative assumption).
        if position is not None:
            side, stop, target = position["side"], position["stop"], position["target"]
            if side == 1:
                if o[i] <= stop and i > position["entry_index"]:
                    close_position(i, o[i], "stop (gap)")
                elif l[i] <= stop:
                    close_position(i, stop, "stop")
                elif h[i] >= target:
                    close_position(i, target, "target")
            else:
                if o[i] >= stop and i > position["entry_index"]:
                    close_position(i, o[i], "stop (gap)")
                elif h[i] >= stop:
                    close_position(i, stop, "stop")
                elif l[i] <= target:
                    close_position(i, target, "target")

        # 3. Time stop at the close.
        if position is not None and config.max_holding_candles is not None \
                and i - position["entry_index"] + 1 >= config.max_holding_candles:
            close_position(i, c[i], "time")

        # 4. Mark to market at the close.
        if position is not None:
            candles_in_market += 1
            unrealised = position["side"] * (_fill(c[i], position["side"], False, config) - position["entry_fill"]) \
                * OUNCES_PER_LOT * position["lots"]
            curve_equity.append(equity + unrealised)
        else:
            curve_equity.append(equity)
        curve_time.append(time[i])

    open_at_end = position is not None
    if open_at_end:
        close_position(n - 1, c[n - 1], "end of data")
        curve_equity[-1] = equity

    return {
        "trades": trades,
        "curve": pd.Series(curve_equity, index=pd.DatetimeIndex(curve_time), dtype=float),
        "ending_balance": equity,
        "total_costs": total_costs,
        "candles": n - max(first_index, 1),
        "candles_in_market": candles_in_market,
        "skipped_signals_no_atr": skipped_no_atr,
        "open_position_closed_at_end": open_at_end,
    }


def summarise(result: dict, config: ExecutionConfig, candles: pd.DataFrame, first_index: int) -> dict:
    """Performance statistics from a simulation. Ratios that are undefined are None, never 0."""
    trades, curve = result["trades"], result["curve"]
    pnl = np.array([t["pnl"] for t in trades], dtype=float)
    r = np.array([t["r_multiple"] for t in trades], dtype=float)
    wins, losses = pnl[pnl > 0], pnl[pnl < 0]
    start_balance = config.starting_balance

    peak = np.maximum.accumulate(np.concatenate([[start_balance], curve.to_numpy()]))
    drawdown = (peak[1:] - curve.to_numpy()) / peak[1:] if len(curve) else np.array([])
    daily = curve.groupby(curve.index.floor("D")).last()
    daily_returns = daily.pct_change().dropna()
    sharpe = None
    if len(daily_returns) >= 20 and daily_returns.std() > 0:
        sharpe = float(daily_returns.mean() / daily_returns.std() * np.sqrt(252))

    close = candles["close"].to_numpy(dtype=float)
    by_side = {}
    for side in ("LONG", "SHORT"):
        side_pnl = np.array([t["pnl"] for t in trades if t["direction"] == side], dtype=float)
        by_side[side.lower()] = {"trades": int(len(side_pnl)), "net_pnl": round(float(side_pnl.sum()), 2),
                                 "win_rate": float((side_pnl > 0).mean() * 100) if len(side_pnl) else None}
    reasons: dict[str, int] = {}
    for t in trades:
        reasons[t["exit_reason"]] = reasons.get(t["exit_reason"], 0) + 1

    return {
        "starting_balance": start_balance,
        "ending_balance": round(result["ending_balance"], 2),
        "total_return_percent": (result["ending_balance"] / start_balance - 1) * 100,
        "buy_and_hold_return_percent": (close[-1] / close[first_index] - 1) * 100 if len(close) > first_index else None,
        "trade_count": len(trades),
        "win_rate": float(len(wins) / len(trades) * 100) if trades else None,
        "profit_factor": float(wins.sum() / -losses.sum()) if len(losses) and len(wins) else None,
        "average_r": float(r.mean()) if trades else None,
        "average_win": float(wins.mean()) if len(wins) else None,
        "average_loss": float(losses.mean()) if len(losses) else None,
        "max_drawdown_percent": float(drawdown.max() * 100) if len(drawdown) else 0.0,
        "sharpe_ratio": sharpe,
        "exposure_percent": result["candles_in_market"] / result["candles"] * 100 if result["candles"] else 0.0,
        "average_holding_candles": float(np.mean([t["holding_candles"] for t in trades])) if trades else None,
        "total_costs": round(result["total_costs"], 2),
        "gross_pnl_before_costs": round(float(pnl.sum()) + result["total_costs"], 2),
        "by_direction": by_side,
        "exit_reasons": reasons,
    }


def downsample_curve(curve: pd.Series, starting_balance: float, start_time) -> list[dict]:
    """Equity curve for display: at most MAX_CURVE_POINTS points, always including the last."""
    points = [{"time": pd.Timestamp(start_time).isoformat(), "equity": round(starting_balance, 2)}]
    if len(curve) == 0:
        return points
    step = max(1, -(-len(curve) // MAX_CURVE_POINTS))   # ceiling division
    indices = list(range(step - 1, len(curve), step))
    if indices[-1] != len(curve) - 1:
        indices.append(len(curve) - 1)
    points += [{"time": curve.index[i].isoformat(), "equity": round(float(curve.iloc[i]), 2)} for i in indices]
    return points
