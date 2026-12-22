"""News Monitor: public Google News RSS headlines with a keyword tone heuristic."""
import re
import urllib.parse
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

from data_collection.http import SourceError, get

FEED = "https://news.google.com/rss/search?{}"
CURRENCY = {
    "EUR": ("euro", "eur", "bce", "ecb"),
    "USD": ("dólar", "dolar", "dollar", "usd", "fed", "reserva federal"),
    "GBP": ("libra", "pound", "sterling", "gbp", "banco de inglaterra", "boe"),
    "JPY": ("yen", "jpy", "boj", "banco de japón"),
    "AUD": ("dólar australiano", "aussie", "aud", "rba"),
}
UP = ("sube", "suben", "al alza", "rebote", "recuperación", "alza", "avanza", "repunta", "gana", "ganancias", "fortalece", "máximo",
      "rebota", "rises", "rise", "gains", "climbs", "jumps", "rallies", "rally", "strengthens",
      "surges", "higher", "bullish", "firmer")
DOWN = ("cae", "caen", "a la baja", "baja", "retrocede", "pierde", "pérdidas", "debilita", "cede", "mínimo",
        "se hunde", "falls", "fall", "drops", "slides", "slips", "weakens", "tumbles", "plunges",
        "lower", "bearish", "softer")


def mentions(text, names):
    low = f" {text.lower()} "
    return any(re.search(rf"(?<![\w]){re.escape(n)}(?![\w])", low) for n in names)


def tone(title, symbol):
    """+1 if the headline suggests the pair rises, -1 if it falls, 0 if unclear.

    A move of the quote currency alone counts in the opposite direction:
    "el dólar se fortalece" is bearish for EUR/USD.
    """
    low = title.lower()
    up = sum(bool(re.search(rf"(?<!\w){re.escape(w)}(?!\w)", low)) for w in UP)
    down = sum(bool(re.search(rf"(?<!\w){re.escape(w)}(?!\w)", low)) for w in DOWN)
    raw = (up > down) - (down > up)
    base, quote = symbol.split("/")
    if symbol.lower() in low or mentions(title, CURRENCY[base]):
        return raw
    if mentions(title, CURRENCY[quote]):
        return -raw
    return 0


def parse(xml, symbol, limit=30):
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as e:
        raise SourceError("El feed de noticias no es XML válido") from e
    items = []
    for item in root.iter("item"):
        title = (item.findtext("title") or "").strip()
        source = (item.findtext("source") or "").strip()
        if source and title.endswith(" - " + source):
            title = title[: -len(source) - 3]
        try:
            published = int(parsedate_to_datetime(item.findtext("pubDate")).timestamp())
        except (TypeError, ValueError):
            published = 0
        items.append(dict(title=title, source=source, link=item.findtext("link") or "",
                          published=published, tone=tone(title, symbol)))
    items.sort(key=lambda i: -i["published"])
    return items[:limit]


def monitor(symbol, language="es"):
    region = {"es": ("es-419", "US", "US:es-419"), "en": ("en-US", "US", "US:en")}[language]
    query = urllib.parse.urlencode(dict(q=f'"{symbol}" when:7d', hl=region[0], gl=region[1],
                                        ceid=region[2]))
    items = parse(get(FEED.format(query), ttl=300), symbol)
    tones = [i["tone"] for i in items]
    return dict(symbol=symbol, source="Google Noticias (RSS)", items=items,
                summary=dict(up=tones.count(1), down=tones.count(-1), neutral=tones.count(0)))
