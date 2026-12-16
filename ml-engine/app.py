from typing import Literal
from fastapi import FastAPI
from pydantic import BaseModel, Field, model_validator
import numpy as np

from data_collection.market import candles
from feature_engineering.features import features
from preprocessing.labels import labels
from training.ensemble import fit
from evaluation.validation import walk_forward
from prediction.signals import signal, vote
from backtesting.simulation import simulate

app = FastAPI(title="Angelo · Simulador local")


@app.get("/health")
async def health():
    return {"status": "ok"}


class Market(BaseModel):
    symbol: Literal["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]
    period: Literal[1, 5, 15, 30, 60]
    epoch: int = Field(gt=0)
    now: int = Field(gt=0)
    enabled: list[Literal["XGBoost", "LightGBM", "Random Forest"]] = Field(min_length=1, max_length=3)
    trees: int = Field(ge=10, le=150)
    depth: int = Field(ge=2, le=8)
    threshold: float = Field(ge=.34, le=.95)

    @model_validator(mode="after")
    def clock(self):
        if self.now < self.epoch or self.now - self.epoch > 86400*366:
            raise ValueError("Reloj fuera del intervalo simulado")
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
