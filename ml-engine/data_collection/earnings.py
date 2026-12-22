"""Earnings Analyst: official Finnhub API (free key in FINNHUB_API_KEY)."""
import datetime as dt
import os
import urllib.parse

from data_collection.http import SourceError, get_json

API = "https://finnhub.io/api/v1/"


def key():
    token = os.environ.get("FINNHUB_API_KEY", "").strip()
    if not token:
        raise SourceError("Configura FINNHUB_API_KEY (clave gratuita en finnhub.io) para usar "
                          "Earnings Analyst")
    return token


def call(path, **params):
    query = urllib.parse.urlencode({**params, "token": key()})
    return get_json(API + path + "?" + query, ttl=1800)


def calendar(days=7, today=None):
    start = today or dt.date.today()
    data = call("calendar/earnings", **{"from": start.isoformat(),
                                        "to": (start + dt.timedelta(days=days)).isoformat()})
    rows = [dict(symbol=r.get("symbol"), date=r.get("date"), hour=r.get("hour") or "",
                 eps_estimate=r.get("epsEstimate"), revenue_estimate=r.get("revenueEstimate"))
            for r in data.get("earningsCalendar", []) if r.get("symbol")]
    # Largest expected revenue first: the most followed reports.
    rows.sort(key=lambda r: (r["date"], -(r["revenue_estimate"] or 0)))
    return rows[:60]


def summarize(history):
    """Beat rate and surprise statistics from quarterly EPS actuals vs. estimates."""
    quarters = [q for q in history if q.get("actual") is not None and q.get("estimate") is not None]
    quarters.sort(key=lambda q: q.get("period") or "")
    rows = [dict(period=q.get("period"), actual=float(q["actual"]), estimate=float(q["estimate"]),
                 surprise=float(q["actual"]) - float(q["estimate"]),
                 surprise_pct=(float(q["surprisePercent"]) if q.get("surprisePercent") is not None
                               else None))
            for q in quarters]
    beats = sum(r["surprise"] > 0 for r in rows)
    pct = [r["surprise_pct"] for r in rows if r["surprise_pct"] is not None]
    growth = (rows[-1]["actual"] / rows[0]["actual"] - 1
              if len(rows) > 1 and rows[0]["actual"] > 0 else None)
    return dict(quarters=rows, beats=beats, misses=sum(r["surprise"] < 0 for r in rows),
                beat_rate=beats / len(rows) if rows else None,
                average_surprise_pct=sum(pct) / len(pct) if pct else None, eps_growth=growth)


def analyst(symbol, today=None):
    symbol = symbol.upper()
    history = call("stock/earnings", symbol=symbol)
    if not isinstance(history, list):
        raise SourceError("Finnhub devolvió un formato inesperado")
    start = today or dt.date.today()
    upcoming = call("calendar/earnings", symbol=symbol, **{
        "from": start.isoformat(), "to": (start + dt.timedelta(days=120)).isoformat()})
    nxt = sorted(upcoming.get("earningsCalendar", []), key=lambda r: r.get("date") or "")
    return dict(symbol=symbol, source="Finnhub", **summarize(history),
                next=dict(date=nxt[0].get("date"), hour=nxt[0].get("hour") or "",
                          eps_estimate=nxt[0].get("epsEstimate")) if nxt else None)
