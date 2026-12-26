#!/usr/bin/env python3
"""Fetch latest international and economic news from public RSS feeds."""

from __future__ import annotations

import datetime as dt
import email.utils
import hashlib
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any

USER_AGENT = (
    "Mozilla/5.0 (compatible; GlobalWireBot/1.0; "
    "+https://github.com/Jaycepronim/simpletestproject)"
)
TIMEOUT_SECONDS = 15
MAX_ITEMS_PER_FEED = 18

FEEDS = [
    {
        "id": "gnews-kr-world",
        "name": "Google 뉴스 (국제)",
        "category": "international",
        "lang": "ko",
        "url": "https://news.google.com/rss/headlines/section/topic/WORLD?hl=ko&gl=KR&ceid=KR:ko",
    },
    {
        "id": "gnews-kr-business",
        "name": "Google 뉴스 (경제)",
        "category": "economy",
        "lang": "ko",
        "url": "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=ko&gl=KR&ceid=KR:ko",
    },
    {
        "id": "bbc-world",
        "name": "BBC World",
        "category": "international",
        "lang": "en",
        "url": "https://feeds.bbci.co.uk/news/world/rss.xml",
    },
    {
        "id": "cnbc-economy",
        "name": "CNBC Economy",
        "category": "economy",
        "lang": "en",
        "url": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258",
    },
]

TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")


def strip_html(text: str) -> str:
    if not text:
        return ""
    unescaped = html.unescape(text)
    cleaned = TAG_RE.sub(" ", unescaped)
    return WS_RE.sub(" ", cleaned).strip()


def parse_date(raw: str | None) -> dt.datetime | None:
    if not raw:
        return None
    raw = raw.strip()
    try:
        parsed = email.utils.parsedate_to_datetime(raw)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except Exception:
        pass
    try:
        iso = raw.replace("Z", "+00:00")
        parsed = dt.datetime.fromisoformat(iso)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except Exception:
        return None


def split_google_title(title: str, default_source: str) -> tuple[str, str]:
    if " - " in title:
        parts = title.rsplit(" - ", 1)
        if len(parts[0].strip()) >= 8 and 1 <= len(parts[1].strip()) <= 40:
            return parts[0].strip(), parts[1].strip()
    return title.strip(), default_source


def fetch_feed(feed: dict[str, str]) -> list[dict[str, Any]]:
    req = urllib.request.Request(
        feed["url"],
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
        raw_bytes = resp.read()

    root = ET.fromstring(raw_bytes)
    items: list[dict[str, Any]] = []

    # RSS 2.0 <item>
    channel_items = root.findall(".//channel/item")
    if channel_items:
        for entry in channel_items[:MAX_ITEMS_PER_FEED]:
            raw_title = strip_html(entry.findtext("title") or "")
            link = (entry.findtext("link") or "").strip()
            if not raw_title or not link:
                continue

            source_el = entry.find("source")
            source_name = strip_html(source_el.text or "") if source_el is not None else ""
            if not source_name:
                title, source_name = split_google_title(raw_title, feed["name"])
            else:
                title, _ = split_google_title(raw_title, source_name)

            description = strip_html(entry.findtext("description") or "")
            # Remove redundant Google News title echo in description
            if description.lower().startswith(title[:24].lower()):
                description = ""
            if len(description) > 180:
                description = description[:177].rstrip() + "…"

            pub_dt = parse_date(entry.findtext("pubDate"))
            pub_iso = pub_dt.isoformat().replace("+00:00", "Z") if pub_dt else ""
            uid = hashlib.sha1(f"{link}|{title}".encode("utf-8")).hexdigest()[:12]

            items.append(
                {
                    "id": uid,
                    "title": title,
                    "link": link,
                    "source": source_name or feed["name"],
                    "feed": feed["id"],
                    "category": feed["category"],
                    "lang": feed["lang"],
                    "summary": description,
                    "publishedAt": pub_iso,
                }
            )
        return items

    # Atom fallback
    ns = {"a": "http://www.w3.org/2005/Atom"}
    for entry in root.findall("a:entry", ns)[:MAX_ITEMS_PER_FEED]:
        title = strip_html(entry.findtext("a:title", "", ns))
        link_el = entry.find("a:link", ns)
        link = (link_el.attrib.get("href", "") if link_el is not None else "").strip()
        if not title or not link:
            continue
        summary = strip_html(
            entry.findtext("a:summary", "", ns) or entry.findtext("a:content", "", ns)
        )
        if len(summary) > 180:
            summary = summary[:177].rstrip() + "…"
        pub_dt = parse_date(
            entry.findtext("a:published", "", ns) or entry.findtext("a:updated", "", ns)
        )
        pub_iso = pub_dt.isoformat().replace("+00:00", "Z") if pub_dt else ""
        uid = hashlib.sha1(f"{link}|{title}".encode("utf-8")).hexdigest()[:12]
        items.append(
            {
                "id": uid,
                "title": title,
                "link": link,
                "source": feed["name"],
                "feed": feed["id"],
                "category": feed["category"],
                "lang": feed["lang"],
                "summary": summary,
                "publishedAt": pub_iso,
            }
        )
    return items


def main() -> int:
    all_items: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    feed_status: list[dict[str, Any]] = []

    for feed in FEEDS:
        try:
            fetched = fetch_feed(feed)
            added = 0
            for item in fetched:
                dedup_key = re.sub(r"\W+", "", item["title"].lower())[:48]
                if dedup_key and dedup_key in seen_keys:
                    continue
                if dedup_key:
                    seen_keys.add(dedup_key)
                all_items.append(item)
                added += 1
            feed_status.append(
                {"id": feed["id"], "name": feed["name"], "ok": True, "count": added}
            )
            print(f"[OK] {feed['name']}: {added} items")
        except (urllib.error.URLError, ET.ParseError, TimeoutError, OSError) as exc:
            feed_status.append(
                {
                    "id": feed["id"],
                    "name": feed["name"],
                    "ok": False,
                    "error": str(exc),
                    "count": 0,
                }
            )
            print(f"[WARN] {feed['name']} failed: {exc}", file=sys.stderr)

    all_items.sort(key=lambda x: x.get("publishedAt") or "", reverse=True)

    output_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, "news.json")

    if not all_items and os.path.exists(output_path):
        print("[WARN] No new items fetched; keeping existing data/news.json", file=sys.stderr)
        return 0

    payload = {
        "updatedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "totalCount": len(all_items),
        "feeds": feed_status,
        "items": all_items,
    }

    with open(output_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    print(f"Wrote {len(all_items)} items to {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
