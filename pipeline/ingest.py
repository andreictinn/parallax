"""OWASP LLM01-hardened async RSS/Atom ingestion and sanitization."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from html import unescape
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import feedparser
import httpx

from pipeline.config_loader import FeedConfig, TrackConfig
from pipeline.models import FeedItem, TrackId

logger = logging.getLogger(__name__)

MAX_SUMMARY_CHARS = 1200
MAX_TITLE_CHARS = 200
DEFAULT_MAX_CANDIDATES_PER_TRACK = 40
DEFAULT_MAX_CANDIDATES_PER_OUTLET = 10
TRACKING_QUERY_PARAMS = frozenset(
    {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"}
)
CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
WHITESPACE_RE = re.compile(r"\s+")


class _SafeHTMLTextExtractor(HTMLParser):
    """Strips all HTML tags while ignoring `<script>` and `<style>` blocks."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self._chunks: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in {"script", "style", "noscript"}:
            self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in {"script", "style", "noscript"} and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(data)

    def handle_entityref(self, name: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(unescape(f"&{name};"))

    def handle_charref(self, name: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(unescape(f"&#{name};"))

    def get_text(self) -> str:
        return " ".join(self._chunks)


def sanitize_untrusted_text(raw: str, max_chars: int = MAX_SUMMARY_CHARS) -> str:
    """Strip HTML, scripts, control characters, and collapse whitespace (OWASP LLM01)."""
    if not raw:
        return ""
    extractor = _SafeHTMLTextExtractor()
    extractor.feed(raw)
    extractor.close()
    text = CONTROL_CHARS_RE.sub(" ", extractor.get_text())
    # Neutralize any attempts to close our XML delimiter tag inside external text
    text = text.replace("</untrusted_rss_item>", "[/untrusted_rss_item]")
    text = text.replace("<untrusted_rss_item>", "[untrusted_rss_item]")
    normalized = WHITESPACE_RE.sub(" ", text).strip()
    if len(normalized) > max_chars:
        return normalized[: max_chars - 1].rstrip() + "…"
    return normalized


def normalize_https_url(raw_url: str) -> str | None:
    """Normalize an RSS link and enforce strict `https://` scheme."""
    candidate = raw_url.strip()
    if not candidate:
        return None
    if candidate.startswith("http://"):
        candidate = "https://" + candidate[len("http://") :]
    if not candidate.lower().startswith("https://"):
        return None
    try:
        parsed = urlparse(candidate)
    except ValueError:
        return None
    if parsed.scheme != "https" or not parsed.netloc or "." not in parsed.netloc:
        return None
    if parsed.username or parsed.password:
        return None

    filtered_query = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k.lower() not in TRACKING_QUERY_PARAMS
    ]
    cleaned = parsed._replace(
        scheme="https",
        fragment="",
        query=urlencode(filtered_query),
    )
    return urlunparse(cleaned)


def _parse_entry_datetime(entry: feedparser.FeedParserDict) -> datetime | None:
    parsed_tuple = entry.get("published_parsed") or entry.get("updated_parsed")
    if parsed_tuple is None:
        return None
    try:
        year, month, day, hour, minute, second = (
            int(parsed_tuple[0]),
            int(parsed_tuple[1]),
            int(parsed_tuple[2]),
            int(parsed_tuple[3]),
            int(parsed_tuple[4]),
            int(parsed_tuple[5]),
        )
        return datetime(year, month, day, hour, minute, second, tzinfo=UTC)
    except (IndexError, TypeError, ValueError):
        return None


def parse_feed_xml(
    xml_bytes: bytes,
    *,
    track_id: TrackId,
    outlet: str,
    cutoff_utc: datetime | None = None,
) -> list[FeedItem]:
    """Parse raw RSS/Atom bytes into sanitized `FeedItem` objects."""
    parsed = feedparser.parse(xml_bytes)
    items: list[FeedItem] = []

    for entry in parsed.entries:
        raw_link = str(entry.get("link") or "")
        safe_url = normalize_https_url(raw_link)
        if not safe_url:
            continue

        published_dt = _parse_entry_datetime(entry)
        if cutoff_utc is not None and published_dt is not None and published_dt < cutoff_utc:
            continue

        title = sanitize_untrusted_text(str(entry.get("title") or ""), max_chars=MAX_TITLE_CHARS)
        if not title:
            continue

        raw_summary = str(entry.get("summary") or entry.get("description") or "")
        summary = sanitize_untrusted_text(raw_summary, max_chars=MAX_SUMMARY_CHARS)
        item_hash = hashlib.sha256(safe_url.encode("utf-8")).hexdigest()[:10]

        items.append(
            FeedItem(
                item_id=f"{track_id[:4]}-{item_hash}",
                track_id=track_id,
                outlet=outlet,
                title=title,
                summary=summary or title,
                url=safe_url,
                published_at=published_dt.isoformat().replace("+00:00", "Z")
                if published_dt
                else None,
            )
        )
    return items


@dataclass
class FeedHealth:
    outlet: str
    url: str
    ok: bool
    item_count: int
    error: str | None = None


async def _fetch_single_feed(
    client: httpx.AsyncClient,
    feed: FeedConfig,
    track_id: TrackId,
    cutoff_utc: datetime,
) -> tuple[list[FeedItem], FeedHealth]:
    try:
        response = await client.get(feed.url, follow_redirects=True)
        response.raise_for_status()
        items = parse_feed_xml(
            response.content,
            track_id=track_id,
            outlet=feed.name,
            cutoff_utc=cutoff_utc,
        )
        return items, FeedHealth(
            outlet=feed.name,
            url=feed.url,
            ok=True,
            item_count=len(items),
        )
    except Exception as exc:
        logger.warning("Feed degraded [%s]: %s", feed.name, exc)
        return [], FeedHealth(
            outlet=feed.name,
            url=feed.url,
            ok=False,
            item_count=0,
            error=str(exc),
        )


async def fetch_track_items(
    track: TrackConfig,
    lookback_hours: int,
    now_utc: datetime | None = None,
) -> tuple[list[FeedItem], list[FeedHealth]]:
    """Fetch and deduplicate all feeds for a track with per-feed fault isolation."""
    now = now_utc or datetime.now(UTC)
    cutoff = now - timedelta(hours=lookback_hours)

    headers = {"User-Agent": "ParallaxBriefingBot/1.0 (+https://github.com/andreictinn/parallax)"}
    async with httpx.AsyncClient(timeout=15.0, headers=headers) as client:
        results = await asyncio.gather(
            *[_fetch_single_feed(client, feed, track.id, cutoff) for feed in track.feeds]
        )

    deduped: list[FeedItem] = []
    seen_urls: set[str] = set()
    seen_titles: set[str] = set()
    health_reports: list[FeedHealth] = []

    for items, health in results:
        health_reports.append(health)
        for item in items:
            norm_title = re.sub(r"[^a-z0-9]+", "", item.title.lower())
            if item.url in seen_urls or norm_title in seen_titles:
                continue
            seen_urls.add(item.url)
            seen_titles.add(norm_title)
            deduped.append(item)

    return deduped, health_reports


def _sort_key_newest_first(item: FeedItem) -> tuple[int, float]:
    """Return a sort key placing newest ISO-timestamped items first."""
    if not item.published_at:
        return (1, 0.0)
    try:
        parsed = datetime.fromisoformat(item.published_at.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return (0, -parsed.timestamp())
    except ValueError:
        return (1, 0.0)


def select_triage_candidates(
    items: list[FeedItem],
    track: TrackConfig,
    *,
    max_total: int = DEFAULT_MAX_CANDIDATES_PER_TRACK,
    max_per_outlet: int = DEFAULT_MAX_CANDIDATES_PER_OUTLET,
) -> list[FeedItem]:
    """Deterministically cap Stage 1 candidates while preserving tier-1 & outlet diversity.

    Groups items by outlet (each sorted newest-first), then round-robins across outlets
    ordered by feed tier (tier 1 before tier 2) and name so noisy feeds cannot crowd out
    slower, high-signal outlets.
    """
    if max_total <= 0 or max_per_outlet <= 0 or not items:
        return []

    tier_by_outlet = {feed.name: feed.tier for feed in track.feeds}
    by_outlet: dict[str, list[FeedItem]] = {}
    for item in items:
        by_outlet.setdefault(item.outlet, []).append(item)

    for outlet_items in by_outlet.values():
        outlet_items.sort(key=_sort_key_newest_first)

    ordered_outlets = sorted(
        by_outlet.keys(),
        key=lambda outlet: (tier_by_outlet.get(outlet, 2), outlet.lower()),
    )

    selected: list[FeedItem] = []
    round_idx = 0
    while len(selected) < max_total and round_idx < max_per_outlet:
        added_this_round = False
        for outlet in ordered_outlets:
            outlet_items = by_outlet[outlet]
            if round_idx < len(outlet_items):
                selected.append(outlet_items[round_idx])
                added_this_round = True
                if len(selected) >= max_total:
                    break
        if not added_this_round:
            break
        round_idx += 1

    return selected


def format_untrusted_items_xml(items: list[FeedItem]) -> str:
    """Wrap sanitized feed items inside `<untrusted_rss_item>` delimiters (OWASP LLM01)."""
    blocks: list[str] = []
    for item in items:
        blocks.append(
            "\n".join(
                [
                    f'<untrusted_rss_item id="{item.item_id}" outlet="{item.outlet}">',
                    f"  <title>{item.title}</title>",
                    f"  <url>{item.url}</url>",
                    f"  <published_at>{item.published_at or 'unknown'}</published_at>",
                    f"  <summary>{item.summary}</summary>",
                    "</untrusted_rss_item>",
                ]
            )
        )
    return "\n".join(blocks)
