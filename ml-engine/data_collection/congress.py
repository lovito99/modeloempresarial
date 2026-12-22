"""Pelosi Tracker: Periodic Transaction Reports filed with the Clerk of the U.S. House.

Official public disclosures (STOCK Act). Members report up to 45 days after a trade, so this
is a record of past disclosures, never a real-time signal.
"""
import datetime as dt
import io
import re
import xml.etree.ElementTree as ET
import zipfile

from pypdf import PdfReader

from data_collection.http import SourceError, get

INDEX = "https://disclosures-clerk.house.gov/public_disc/financial-pdfs/{year}FD.zip"
REPORT = "https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/{year}/{doc}.pdf"
TYPES = {"P": "Compra", "S": "Venta", "S (partial)": "Venta parcial", "E": "Canje"}
OWNERS = {"SP": "Cónyuge", "JT": "Conjunta", "DC": "Hijo dependiente", "": "Titular"}
ROW = re.compile(
    r"(?:\b(?P<owner>SP|JT|DC)\s+)?(?P<asset>[^\[\x1e]+?)\s*\[(?P<kind>[A-Z]{2})\]\s+"
    r"(?P<type>S \(partial\)|P|S|E)\s+(?P<date>\d\d/\d\d/\d{4})\s+(?P<notified>\d\d/\d\d/\d{4})"
    r"\s+(?P<amount>(?:Over\s+)?\$[\d,]+(?:\s*-\s*\$[\d,]+)?)")
TICKER = re.compile(r"\(([A-Z][A-Z.]{0,5})\)\s*$")


def filings(member, year):
    """PTR filings of a member in one year's index, newest first."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(get(INDEX.format(year=year), ttl=3600 * 6,
                                                 timeout=30)))
        root = ET.fromstring(archive.read(f"{year}FD.xml"))
    except SourceError:
        raise
    except Exception as e:
        raise SourceError("El índice de la Cámara cambió de formato") from e
    rows = []
    for m in root.iter("Member"):
        if (m.findtext("Last") or "").strip().lower() != member.lower():
            continue
        if (m.findtext("FilingType") or "") != "P":
            continue
        date = dt.datetime.strptime(m.findtext("FilingDate"), "%m/%d/%Y").date()
        doc = m.findtext("DocID")
        rows.append(dict(doc_id=doc, filed=date.isoformat(), year=year,
                         name=f"{m.findtext('First')} {m.findtext('Last')}".strip(),
                         district=m.findtext("StateDst") or "",
                         url=REPORT.format(year=year, doc=doc)))
    return sorted(rows, key=lambda r: r["filed"], reverse=True)


def amount_range(text):
    values = [int(v.replace(",", "")) for v in re.findall(r"\$([\d,]+)", text)]
    if text.startswith("Over"):
        return values[0], None
    return values[0], values[-1]


def transactions(text):
    """Rows of an electronically filed PTR. Scanned paper filings yield no rows."""
    # Labels drawn with unmapped glyphs come out as NUL characters ("D\0\0\0: ...").
    text = text.replace("\x00", " ")
    text = re.sub(r"^.*?\$200\?", " ", text, count=1, flags=re.S)
    text = re.sub(r"ID Owner Asset Transaction.*?\$200\?", " ", text, flags=re.S)
    text = re.split(r"\* For the complete list", text)[0]
    text = re.sub(r"Filing ID #\d+", " ", text)
    text = re.sub(r"^F\s+S\s+:.*$", " ", text, flags=re.M)
    details = []

    def mark(match):
        details.append(match.group(1).strip())
        return "\x1e"

    text = re.sub(r"^D\s+:\s*(.*)$", mark, text, flags=re.M)
    rows = []
    for i, chunk in enumerate(text.split("\x1e")):
        flat = " ".join(chunk.split())
        # A line break inside an amount ("$15,\n001") must not split the number.
        flat = re.sub(r"(\$[\d,]*\d,) (\d{3})", r"\1\2", flat)
        match = ROW.search(flat)
        if not match:
            continue
        asset, owner = match["asset"].strip(), match["owner"] or ""
        # A detail line that wraps leaves its tail before the next row: give it back.
        parts = re.split(r"(?:^|\s)(SP|JT|DC)\s+", asset)
        if len(parts) > 1:
            tail, owner, asset = parts[0].strip(), parts[-2], parts[-1].strip()
            if tail and rows:
                rows[-1]["description"] = (rows[-1]["description"] + " " + tail).strip()
        ticker = TICKER.search(asset)
        low, high = amount_range(" ".join(match["amount"].split()))
        if low < 1001 or (high is not None and high < low):
            low = high = None  # Official ranges start at $1,001: anything else is a misread.
        rows.append(dict(
            owner=OWNERS[owner], asset=TICKER.sub("", asset).strip(" -"),
            ticker=ticker.group(1) if ticker else None, kind=match["kind"],
            type=TYPES[match["type"]],
            date=dt.datetime.strptime(match["date"], "%m/%d/%Y").date().isoformat(),
            notified=dt.datetime.strptime(match["notified"], "%m/%d/%Y").date().isoformat(),
            amount_min=low, amount_max=high,
            description=details[i] if i < len(details) else ""))
    return rows


def report(filing):
    pdf = get(filing["url"], ttl=86400 * 30, timeout=30)
    try:
        text = "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(pdf)).pages)
    except Exception:
        return []
    return transactions(text)


def summary(rows):
    by_ticker = {}
    for r in rows:
        if not r["ticker"]:
            continue
        s = by_ticker.setdefault(r["ticker"], dict(ticker=r["ticker"], asset=r["asset"], buys=0,
                                                   sells=0, amount_min=0, last=r["date"]))
        s["buys" if r["type"] == "Compra" else "sells"] += r["type"] != "Canje"
        s["amount_min"] += r["amount_min"] or 0
        s["last"] = max(s["last"], r["date"])
    return sorted(by_ticker.values(), key=lambda s: (-s["amount_min"], s["ticker"]))


def tracker(member="Pelosi", limit=8, today=None):
    year = (today or dt.date.today()).year
    found = filings(member, year)
    if len(found) < limit:
        try:
            found += filings(member, year - 1)
        except SourceError:
            pass
    reports = []
    for filing in found[:limit]:
        try:
            rows = report(filing)
        except SourceError:
            rows = None
        reports.append(dict(filing, transactions=rows or [], readable=rows is not None and
                            bool(rows)))
    every = [t for r in reports for t in r["transactions"]]
    return dict(member=member, source="Clerk of the U.S. House · Periodic Transaction Reports",
                filings=reports, tickers=summary(every),
                note="Las operaciones se declaran hasta 45 días después de realizarse.")
