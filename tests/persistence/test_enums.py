import re
from pathlib import Path

import pytest

from app.persistence.enums import TranslationLanguage


class TestTranslationLanguage:
    def test_the_values_are_iso_639_3_codes_and_each_is_there_once(self):
        codes = [language.value for language in TranslationLanguage]

        assert all(re.fullmatch(r"[a-z]{3}", code) for code in codes)
        assert len(set(codes)) == len(codes)

    def test_has_the_living_languages_first_and_then_the_historical_ones(self):
        languages = list(TranslationLanguage)

        assert len(languages) == 45
        assert languages[0] is TranslationLanguage.ENGLISH
        assert languages[29] is TranslationLanguage.SWAHILI
        assert languages[30] is TranslationLanguage.ANCIENT_GREEK
        assert languages[-1] is TranslationLanguage.CLASSICAL_ARMENIAN

    @pytest.mark.parametrize(
        ("name", "code"),
        [("GERMAN", "deu"), ("POLISH", "pol"), ("LATIN", "lat"), ("CHINESE", "zho")],
    )
    def test_a_code_is_found_and_is_a_string(self, name, code):
        assert TranslationLanguage(code) is TranslationLanguage[name]
        assert TranslationLanguage(code) == code

    def test_the_frontend_offers_the_same_codes_in_the_same_order(self):
        """frontend/src/api.ts has the list for the dropdown of the panel."""
        source = (Path(__file__).parents[2] / "frontend/src/api.ts").read_text()

        offered = re.findall(r"\{ code: '([a-z]{3})', name: '[^']+' \}", source)

        assert offered == [language.value for language in TranslationLanguage]
