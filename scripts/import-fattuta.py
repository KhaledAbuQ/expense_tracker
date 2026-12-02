"""Import offers from permitted Fattuta Jordan product pages."""

import argparse
import json
import os
import re
import sys
import time
from datetime import date, datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from bs4 import BeautifulSoup


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Keep imports on the selected source and Supabase credentials on their host.
        return None


HTTP = build_opener(NoRedirects())
PRODUCT_PATH = re.compile(r"/jo/en/product/[a-z0-9-]+-(fs[a-z0-9]+)")
STORE_PATH = re.compile(r"/jo/en/stores/([a-z0-9_-]+)")
PRICE = re.compile(r"(\d{1,7}(?:\.\d{1,3})?)\s+JOD")
OFFER_COLUMNS = ("Store", "Price", "Availability", "Last updated")


def parse_offers(html, url, product_key, checked_at):
    page = BeautifulSoup(html, "html.parser")
    for script in page.select('script[type="application/ld+json"]'):
        data = json.loads(script.get_text())
        if isinstance(data, dict) and data.get("@type") == "Product":
            product = data
            break
    else:
        raise ValueError("Product metadata was missing")

    name = product["name"].strip()
    if urlsplit(product["url"]).path != urlsplit(url).path or not name:
        raise ValueError("Product metadata did not match the requested page")
    barcode = next((str(product[key]) for key in ("gtin8", "gtin12", "gtin13", "gtin14", "gtin") if product.get(key)), None)
    if barcode and not re.fullmatch(r"[0-9]{8}|[0-9]{12,14}", barcode):
        barcode = None
    pack = re.search(r",\s*(\d+(?:\.\d+)?\s*(?:kg|g|ml|cl|l))$", name, re.IGNORECASE)

    for table in page.select("main table, table"):
        columns = [cell.get_text(" ", strip=True) for cell in table.select("thead th")]
        if all(column in columns for column in OFFER_COLUMNS):
            indexes = [columns.index(column) for column in OFFER_COLUMNS]
            break
    else:
        raise ValueError("Store price table was missing")

    offers = {}
    for row in table.select("tbody tr"):
        cells = row.find_all(["th", "td"], recursive=False)
        if len(cells) != len(columns):
            raise ValueError("Store price table had an unexpected row format")
        store, price, availability, updated = [cells[index] for index in indexes]
        price_match = PRICE.fullmatch(price.get_text(" ", strip=True))
        availability_text = availability.get_text(" ", strip=True).casefold()
        in_stock = {"in stock": True, "out of stock": False}.get(availability_text)
        if price_match is None:
            if in_stock is not True:
                continue
            raise ValueError("An in-stock offer had no valid JOD price")

        store_link = store.find("a", href=True)
        store_match = STORE_PATH.fullmatch(urlsplit(store_link["href"]).path) if store_link else None
        if not store_match:
            raise ValueError("Offer was missing a store identifier")
        store_key = store_match[1]
        if store_key in offers:
            raise ValueError(f"Duplicate offer for {store_key}")
        published = updated.find("time", datetime=True)

        offers[store_key] = {
            "source": "fattuta-jo",
            "product_key": product_key,
            "store_key": store_key,
            "product_name": name,
            "store_name": store.get_text(" ", strip=True),
            "pack_size": pack[1] if pack else None,
            "barcode": barcode,
            "price_jod": price_match[1],
            "in_stock": in_stock,
            "source_url": url,
            "source_updated_on": date.fromisoformat(published["datetime"]).isoformat() if published else None,
            "checked_at": checked_at,
        }

    if not offers:
        raise ValueError("The page had no usable store prices")
    return list(offers.values())


def fetch_offers(url):
    parts = urlsplit(url)
    product = PRODUCT_PATH.fullmatch(parts.path)
    if parts.scheme != "https" or parts.netloc != "fattuta.com" or not product or parts.query or parts.fragment:
        raise ValueError("Enter an English Fattuta Jordan product URL from fattuta.com/jo/en/product/")

    request = Request(url, headers={"Accept": "text/html", "User-Agent": "PocketExpensesPriceImport/1.0"})
    with HTTP.open(request, timeout=20) as response:
        html = response.read().decode(response.headers.get_content_charset() or "utf-8")
    return parse_offers(html, url, product[1], datetime.now(timezone.utc).isoformat())


def supabase_request(offers):
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    if not re.fullmatch(r"https://[a-z0-9]+\.supabase\.co", url) or not key:
        raise ValueError("Set SUPABASE_URL and SUPABASE_SECRET_KEY on the machine running the importer")

    headers = {
        "apikey": key,
        "Content-Type": "application/json",
    }
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {key}"

    def post(path, payload, prefer=None):
        request_headers = headers if prefer is None else {**headers, "Prefer": prefer}
        request = Request(f"{url}/rest/v1/{path}", json.dumps(payload).encode(), request_headers)
        with HTTP.open(request, timeout=20) as response:
            body = response.read()
            return json.loads(body) if body else None

    groups = {}
    for offer in offers:
        groups.setdefault(offer["product_key"], []).append(offer)
    try:
        # Keep the sitemap image and refresh state on products that already exist.
        index = [{column: group[0][column] for column in ("source", "product_key", "product_name", "source_url")}
                 for group in groups.values()]
        post("grocery_products?on_conflict=source,product_key", index, "resolution=ignore-duplicates,return=minimal")
    except HTTPError as error:
        if error.code != 404:
            raise
        query = urlencode({"on_conflict": "source,product_key,store_key", "select": "product_key,store_key"})
        written = post(f"grocery_prices?{query}", offers, "resolution=merge-duplicates,return=representation")
        if len(written) != len(offers):
            raise ValueError(f"Supabase returned {len(written)} rows for {len(offers)} offers")
        return len(written)

    written = 0
    for product_key, group in groups.items():
        claim = post("rpc/claim_grocery_price_refresh", {"p_product_key": product_key})
        if not claim:
            print(f"Skipped {product_key}: offers are current or the refresh budget is busy.", file=sys.stderr)
            continue
        refreshed = post("rpc/save_grocery_price_refresh", {
            "p_product_key": product_key,
            "p_claim": claim,
            "p_name": group[0]["product_name"],
            "p_barcode": group[0]["barcode"],
            "p_offers": group,
        })
        if not refreshed:
            raise ValueError(f"Could not save the refresh for {product_key}")
        written += len(group)
    return written


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("product_urls", nargs="+", help="English Fattuta Jordan product page URLs")
    parser.add_argument("--write", action="store_true", help="Save prices to the configured Supabase project")
    args = parser.parse_args()
    try:
        offers = {}
        for index, url in enumerate(dict.fromkeys(args.product_urls)):
            if index:
                time.sleep(1)
            for offer in fetch_offers(url):
                offers[(offer["product_key"], offer["store_key"])] = offer

        rows = list(offers.values())
        if args.write:
            print(f"Saved {supabase_request(rows)} store offers to Supabase.")
        else:
            print(json.dumps(rows, indent=2))
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError) as error:
        print(f"Import failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
