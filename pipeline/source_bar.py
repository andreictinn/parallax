"""How many separate publishers stand behind a story, and the stricter bar for Core."""

from __future__ import annotations

from dataclasses import dataclass

from pipeline.config_loader import TrackConfig
from pipeline.ingest import normalize_https_url
from pipeline.models import FeedItem, StoryDeck


@dataclass(frozen=True)
class SourceStrength:
    publishers: frozenset[str]
    has_top_tier: bool

    @property
    def is_single(self) -> bool:
        return len(self.publishers) < 2


def measure_sources(items: list[FeedItem], track: TrackConfig) -> SourceStrength:
    """Count publishers, so two feeds from the same publisher count once."""
    outlets = {item.outlet for item in items}
    feeds = [feed for feed in track.feeds if feed.name in outlets]
    return SourceStrength(
        publishers=frozenset(feed.publisher or feed.name for feed in feeds),
        has_top_tier=any(feed.tier == 1 for feed in feeds),
    )


def label_deck_sources(
    deck: StoryDeck, items: list[FeedItem], track: TrackConfig
) -> SourceStrength:
    """Set the story's label from the sources it cites, and name outlets from the feeds."""
    by_url = {normalize_https_url(item.url): item for item in items}
    cited: list[FeedItem] = []
    for source in deck.sources:
        item = by_url.get(normalize_https_url(source.url))
        if item is not None:
            source.outlet = item.outlet
            cited.append(item)
    strength = measure_sources(cited, track)
    deck.single_source = strength.is_single
    return strength


def core_objection(strength: SourceStrength, exceptions_left: int) -> str | None:
    """Why a story may not run in Core, or None if it may."""
    if not strength.is_single:
        return None
    if not strength.has_top_tier:
        return "only one source, and not a top-tier one"
    if exceptions_left <= 0:
        return "only one source, and today's single-source place is taken"
    return None
