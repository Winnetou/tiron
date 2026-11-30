"""The enumerations of the domain. Each is also a type of the database, with the same
values (see `app/persistence/schema.py`): a test compares them."""

from enum import StrEnum


class LiteratureType(StrEnum):
    """What kind of a work an edition is (the database type `literature_type`)."""

    NOVEL = "NOVEL"
    NOVELLA = "NOVELLA"
    SHORT_STORY = "SHORT_STORY"
    EPIC_POETRY = "EPIC_POETRY"
    POETRY = "POETRY"
    PLAY = "PLAY"
    ESSAY = "ESSAY"
    MEMOIR = "MEMOIR"
    AUTOBIOGRAPHY = "AUTOBIOGRAPHY"
    BIOGRAPHY = "BIOGRAPHY"
    LETTERS = "LETTERS"
    DIARY = "DIARY"
    FOLKTALE = "FOLKTALE"
    FAIRY_TALE = "FAIRY_TALE"
    MYTHOLOGY = "MYTHOLOGY"
    HANDBOOK = "HANDBOOK"
    TEXTBOOK = "TEXTBOOK"
    SCHOLARLY_WORK = "SCHOLARLY_WORK"
    REFERENCE_WORK = "REFERENCE_WORK"
    RELIGIOUS_TEXT = "RELIGIOUS_TEXT"
    HISTORICAL_DOCUMENT = "HISTORICAL_DOCUMENT"
    ANTHOLOGY = "ANTHOLOGY"
    COLLECTION = "COLLECTION"
    SELF_HELP = "SELF_HELP"
    JOKE_COLLECTION = "JOKE_COLLECTION"
    TECHNICAL_MANUAL = "TECHNICAL_MANUAL"
    COOKBOOK = "COOKBOOK"
    GRAPHIC_NOVEL = "GRAPHIC_NOVEL"
    OTHER = "OTHER"


class FlaggedReason(StrEnum):
    """Why the content of an edition is flagged (the database type
    `flagged_reason`)."""

    RACIST = "RACIST"
    ANTISEMITIC = "ANTISEMITIC"
    EXTREME_POLITICS = "EXTREME_POLITICS"
    VIOLENCE = "VIOLENCE"
    ADULT_CONTENT = "ADULT_CONTENT"


class TranslationLanguage(StrEnum):
    """A language that an edition can be translated from: the value is its ISO 639-3
    code (three lower-case letters, which the `original_language` column checks).
    The living languages come first, then the dead and historical ones."""

    ENGLISH = "eng"
    FRENCH = "fra"
    GERMAN = "deu"
    SPANISH = "spa"
    ITALIAN = "ita"
    PORTUGUESE = "por"
    DUTCH = "nld"
    RUSSIAN = "rus"
    POLISH = "pol"
    CZECH = "ces"
    SWEDISH = "swe"
    NORWEGIAN = "nor"
    DANISH = "dan"
    FINNISH = "fin"
    TURKISH = "tur"
    ARABIC = "ara"
    HEBREW = "heb"
    PERSIAN = "fas"
    HINDI = "hin"
    BENGALI = "ben"
    URDU = "urd"
    TAMIL = "tam"
    CHINESE = "zho"
    JAPANESE = "jpn"
    KOREAN = "kor"
    VIETNAMESE = "vie"
    THAI = "tha"
    INDONESIAN = "ind"
    MALAY = "msa"
    SWAHILI = "swa"

    # dead / historical
    ANCIENT_GREEK = "grc"
    LATIN = "lat"
    OLD_ENGLISH = "ang"
    MIDDLE_ENGLISH = "enm"
    OLD_FRENCH = "fro"
    OLD_NORSE = "non"
    GOTHIC = "got"
    SANSKRIT = "san"
    PALI = "pli"
    SUMERIAN = "sux"
    AKKADIAN = "akk"
    ANCIENT_EGYPTIAN = "egy"
    BIBLICAL_HEBREW = "hbo"
    CHURCH_SLAVONIC = "chu"
    CLASSICAL_ARMENIAN = "xcl"
