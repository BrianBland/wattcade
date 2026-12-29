"""yt-dlp asks SoundCloud for the full-size cover of every track a search finds, one after the other. The app shows no covers."""
from yt_dlp.extractor.soundcloud import SoundcloudSearchIE


class SearchNoCoversIE(SoundcloudSearchIE, plugin_name='wattcade'):
    def _extract_thumbnails(self, info):
        return None
