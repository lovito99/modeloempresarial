from typing import Literal
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator
import numpy as np
import pandas as pd

from data_collection.market import candles
from feature_engineering.features import features
from preprocessing.labels import labels, CLASSES
from training.ensemble import fit
from evaluation.validation import walk_forward
from prediction.signals import signal, vote
from backtesting.simulation import simulate
from econometrics.pipeline import run as econometric_study
from scanner.scan import scan as scan_markets, quotes as last_quotes
from data_collection.http import SourceError
from data_collection import news, earnings, congress

app = FastAPI(title="Angelo · Simulador local")


@app.exception_handler(SourceError)
async def source_error(_request: Request, e: SourceError):
    # External sources fail independently of the simulator: report, never invent data.
    return JSONResponse(status_code=502, content={"detail": str(e)})


@app.get("/health")
async def health():
    return {"status": "ok"}


class Clock(BaseModel):
    symbol: Literal["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]
    period: Literal[1, 5, 15, 30, 60]
    epoch: int = Field(gt=0)
    now: int = Field(gt=0)

    @model_validator(mode="after")
    def clock(self):
        if self.now < self.epoch or self.now - self.epoch > 86400*366:
            raise ValueError("Reloj fuera del intervalo simulado")
        return self


class Market(Clock):
    enabled: list[Literal["XGBoost", "LightGBM", "Random Forest"]] = Field(min_length=1, max_length=3)
    trees: int = Field(ge=10, le=150)
    depth: int = Field(ge=2, le=8)
    threshold: float = Field(ge=.34, le=.95)


class Series(Clock):
    horizon: int = Field(default=5, ge=1, le=20)
    test: int = Field(default=120, ge=30, le=300)
    refit: int = Field(default=20, ge=5, le=120)


class Replay(Market):
    at: int = Field(gt=0)
    horizon: int = Field(default=5, ge=1, le=20)

    @model_validator(mode="after")
    def window(self):
        # Seven days before the account epoch still leave 1,800 hourly candles of history.
        if not self.epoch - 7*86400 <= self.at <= self.now - self.horizon*self.period*60:
            raise ValueError("Fecha fuera del historial disponible")
        return self


class Strategy(Market):
    size: Literal[150, 300, 600]
    stake: float = Field(gt=0, le=1000)
    payout: float = Field(gt=0, le=1)
    fee: float = Field(ge=0, le=100)


def dataset(config):
    df = candles(config.symbol, config.period, config.epoch, config.now)
    return df, features(df), labels(df)


@app.post("/analyze")
def analyze(config: Market):
    df, x, y = dataset(config)
    cutoff = len(y)-150
    validation_models = fit(x.iloc[:cutoff], y[:cutoff], config)
    scores, avg = vote(validation_models, x.iloc[cutoff:-1])
    accuracy = lambda p: round(float(np.mean(p.argmax(axis=1) == y[cutoff:]))*100, 1)
    models = fit(x.iloc[:-1], y, config)
    current, consensus = vote(models, x.tail(1))
    return dict(candles=df.tail(240).to_dict("records"), accuracy=accuracy(avg),
                models=[dict(name=name, accuracy=accuracy(scores[name]), **signal(p[0]))
                        for name, p in current.items()],
                **signal(consensus[0], config.threshold))


@app.post("/backtest")
def backtest(config: Strategy):
    df, x, y = dataset(config)
    probabilities = walk_forward(x, y, config, config.size)
    return simulate(df.close.to_numpy()[-config.size-1:], probabilities, config.threshold,
                    config.stake, config.payout, config.fee)


@app.post("/econometrics")
def econometrics(config: Series):
    df = candles(config.symbol, config.period, config.epoch, config.now)
    times = df.time.to_numpy()
    step = config.period * 60
    study = econometric_study(df.close.to_numpy(), config.horizon, config.test, config.refit,
                               max_order=2)
    bt = study.pop("backtest")
    if bt:
        # positions index returns; return i ends with candle i+1.
        times_bt = times[bt.pop("positions") + 1]
        bt["predictions"] = [dict(time=int(t), actual=float(a), predicted=float(p))
                             for t, a, p in zip(times_bt, bt.pop("actual"), bt.pop("predicted"))]
    fc = study.pop("forecast")
    return dict(
        symbol=config.symbol, period=config.period, **study, backtest=bt,
        history=[dict(time=int(t), close=float(c)) for t, c in zip(times[-120:], df.close.tail(120))],
        forecast=[dict(time=int(times[-1] + step*(i+1)), **{k: v[i] for k, v in fc.items()})
                  for i in range(config.horizon)],
    )


@app.post("/scan")
def scan(config: Clock):
    return scan_markets(config.epoch, config.now)


@app.post("/quotes")
def quotes(config: Clock):
    return last_quotes(config.epoch, config.now)


@app.post("/replay")
def replay(config: Replay):
    """Time Machine: the signal the models gave at `at` and what happened next."""
    past = analyze(config.model_copy(update=dict(now=config.at)))
    step = config.period * 60
    future = candles(config.symbol, config.period, config.epoch,
                     config.at + config.horizon * step, config.horizon)
    entry = past["candles"][-1]["close"]
    closes = future.close.to_numpy()
    side = past["side"]
    won = None if side == "HOLD" else bool((closes[0] > entry) if side == "BUY" else (closes[0] < entry))
    return dict(**past, at=config.at, entry=entry, future=future.to_dict("records"),
                outcome=dict(won=won, next_change=float(closes[0] / entry - 1),
                             horizon_change=float(closes[-1] / entry - 1)))


class News(BaseModel):
    symbol: Literal["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]
    language: Literal["es", "en"] = "es"


@app.post("/news")
def news_monitor(config: News):
    return news.monitor(config.symbol, config.language)


class Ticker(BaseModel):
    symbol: str = Field(pattern=r"^[A-Za-z][A-Za-z.]{0,9}$")


@app.post("/earnings/calendar")
def earnings_calendar():
    return earnings.calendar()


@app.post("/earnings/analyst")
def earnings_analyst(config: Ticker):
    return earnings.analyst(config.symbol)


class Member(BaseModel):
    member: str = Field(default="Pelosi", pattern=r"^[A-Za-zÁÉÍÓÚáéíóúÑñ' -]{2,40}$")


@app.post("/congress")
def congress_tracker(config: Member):
    return congress.tracker(config.member.strip())


# ---------------------------------------------------------------------------------------------
# Real data: the backend sends stored candles (e.g. Deriv) instead of using the generator.

class Bar(BaseModel):
    time: int = Field(gt=0)
    open: float = Field(gt=0)
    high: float = Field(gt=0)
    low: float = Field(gt=0)
    close: float = Field(gt=0)
    volume: float | None = None


class Bars(BaseModel):
    symbol: str = Field(pattern=r"^[A-Za-z0-9_]{2,30}$")
    period: Literal[1, 5, 15, 30, 60]
    candles: list[Bar] = Field(min_length=400, max_length=20000)

    @model_validator(mode="after")
    def ordered(self):
        times = [c.time for c in self.candles]
        if any(b <= a for a, b in zip(times, times[1:])):
            raise ValueError("Las velas deben estar ordenadas y sin duplicados")
        return self


class BarsModel(Bars):
    enabled: list[Literal["XGBoost", "LightGBM", "Random Forest"]] = Field(min_length=1, max_length=3)
    trees: int = Field(ge=10, le=150)
    depth: int = Field(ge=2, le=8)
    threshold: float = Field(ge=.34, le=.95)


class BarsSeries(Bars):
    horizon: int = Field(default=5, ge=1, le=20)
    test: int = Field(default=120, ge=30, le=300)
    refit: int = Field(default=20, ge=5, le=120)


def frame(bars):
    df = pd.DataFrame([b.model_dump() for b in bars])
    # Deriv publishes no volume for forex or synthetic indices: a constant column adds nothing.
    df["volume"] = pd.to_numeric(df["volume"], errors="coerce").fillna(0)
    return df[["time", "open", "high", "low", "close", "volume"]]


@app.post("/analyze_series")
def analyze_series(config: BarsModel):
    """Same pipeline as /analyze on stored candles. Holds out the last 20% (max. 300) to validate."""
    df = frame(config.candles)
    x, y = features(df), labels(df)
    hold = min(300, len(y) // 5)
    cutoff = len(y) - hold
    validation_models = fit(x.iloc[:cutoff], y[:cutoff], config)
    scores, avg = vote(validation_models, x.iloc[cutoff:-1])
    truth = y[cutoff:]
    accuracy = lambda p: round(float(np.mean(p.argmax(axis=1) == truth)) * 100, 1)
    majority = round(float(np.bincount(truth, minlength=3).max() / len(truth)) * 100, 1)
    models = fit(x.iloc[:-1], y, config)
    current, consensus = vote(models, x.tail(1))
    counts = np.bincount(y, minlength=3)
    return dict(
        samples=int(len(y)), validation=int(hold), accuracy=accuracy(avg), baseline=majority,
        classes={CLASSES[i]: int(n) for i, n in enumerate(counts)},
        models=[dict(name=name, accuracy=accuracy(scores[name]), **signal(p[0])) for name, p in current.items()],
        first=int(df.time.iloc[0]), last=int(df.time.iloc[-1]), close=float(df.close.iloc[-1]),
        **signal(consensus[0], config.threshold),
    )


@app.post("/econometrics_series")
def econometrics_series(config: BarsSeries):
    df = frame(config.candles)
    times = df.time.to_numpy()
    step = config.period * 60
    study = econometric_study(df.close.to_numpy(), config.horizon, config.test, config.refit, max_order=2)
    bt = study.pop("backtest")
    if bt:
        times_bt = times[bt.pop("positions") + 1]
        bt["predictions"] = [dict(time=int(t), actual=float(a), predicted=float(p))
                             for t, a, p in zip(times_bt, bt.pop("actual"), bt.pop("predicted"))]
    fc = study.pop("forecast")
    return dict(
        symbol=config.symbol, period=config.period, **study, backtest=bt,
        history=[dict(time=int(t), close=float(c)) for t, c in zip(times[-120:], df.close.tail(120))],
        forecast=[dict(time=int(times[-1] + step*(i+1)), **{k: v[i] for k, v in fc.items()})
                  for i in range(config.horizon)],
    )
