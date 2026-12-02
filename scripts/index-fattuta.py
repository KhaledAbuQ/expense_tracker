"""Write the published Fattuta Jordan product index to CSV for Supabase."""

import argparse
import csv
import re
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree


INDEX_URL = "https://fattuta.com/sitemap.xml"
PRODUCT_MAP = re.compile(r"/sitemaps/products-jo-en-\d+\.xml(?:\.gz)?")
PRODUCT_PATH = re.compile(r"/jo/en/product/(.+)-(fs[a-z0-9]+)")
IMAGE_PATH = re.compile(r"/p/[^/]+/[^/]+\.(?:webp|png|jpe?g)", re.IGNORECASE)
FIELDS = ("source", "product_key", "product_name", "source_url", "image_url")


def download_xml(url):
    request = Request(url, headers={"User-Agent": "PocketExpensesPriceImport/1.0"})
    with urlopen(request, timeout=45) as response:
        if response.geturl() != url:
            raise ValueError("The sitemap redirected away from its published URL")
        content = response.read()
    if url.endswith(".gz"):
        import gzip

        content = gzip.decompress(content)
    return ElementTree.fromstring(content)


def product_rows(sitemap):
    for entry in sitemap.findall("{*}url"):
        url = entry.findtext("{*}loc", "")
        parts = urlsplit(url)
        match = PRODUCT_PATH.fullmatch(parts.path)
        if (parts.scheme, parts.netloc) != ("https", "fattuta.com") or not match:
            continue
        slug, product_key = match.groups()
        name = " ".join(slug.split("-")).strip().title()
        image = entry.findtext("{*}image/{*}loc", "")
        image_parts = urlsplit(image)
        if (image_parts.scheme, image_parts.netloc) != ("https", "img.fattuta.com") or not IMAGE_PATH.fullmatch(image_parts.path):
            image = ""
        yield {
            "source": "fattuta-jo",
            "product_key": product_key,
            "product_name": name,
            "source_url": url,
            "image_url": image,
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Path to the CSV file")
    output = parser.parse_args().output
    sitemap_urls = []
    for url in download_xml(INDEX_URL).findall("{*}sitemap/{*}loc"):
        parts = urlsplit(url.text or "")
        if (parts.scheme, parts.netloc) == ("https", "fattuta.com") and PRODUCT_MAP.fullmatch(parts.path):
            sitemap_urls.append(url.text)
    if not sitemap_urls:
        raise ValueError("The sitemap index had no published Jordan product maps")

    products = {}
    for url in sitemap_urls:
        for row in product_rows(download_xml(url)):
            products[row["product_key"]] = row
    if not products:
        raise ValueError("The sitemap contained no recognized product URLs")

    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, FIELDS)
        writer.writeheader()
        writer.writerows(products.values())

    images = sum(bool(row["image_url"]) for row in products.values())
    print(f"Exported {len(products)} products with {images} image links to {output}")


if __name__ == "__main__":
    main()
