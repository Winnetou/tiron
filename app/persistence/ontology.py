"""Domain models (ontology) for the application."""

from typing import Annotated
from uuid import UUID, uuid4

from pydantic import AfterValidator, BaseModel, Field, RootModel, field_validator

from app.persistence.enums import FlaggedReason, LiteratureType, TranslationLanguage


class Work(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    author: str | None = None
    title: str | None = None


class EditionDetails(BaseModel):
    """What is known of an edition besides where and when it was printed (the
    columns of `editions` that a person fills in, see `EditionMetadataUpdate`)."""

    contains_text: bool = True
    flagged_content: bool = False
    # why the content is flagged: only means something when it is
    flagged_reason: FlaggedReason | None = None
    work_type: LiteratureType = LiteratureType.OTHER
    is_translation: bool = False
    # the language it was translated from (its value is an ISO 639-3 code)
    original_language: TranslationLanguage | None = None
    original_title: str | None = None
    translator: str | None = None


class Edition(EditionDetails):
    id: UUID = Field(default_factory=uuid4)
    work_id: UUID
    place: str | None = None
    year: int | None = Field(default=None, ge=1500, le=2030)
    fetched_completed: bool = False
    page_count: int | None = Field(default=None, ge=1)


class ExternalEdition(BaseModel):
    """A ready edition from outside Tiron, such as a public-domain classic from
    wolnelektury.pl. It needs no correction, so it is not an `Edition` (and has no
    pages); it is kept because its spellings are legal ones. The `isbn` is optional,
    the other fields are all required."""

    id: UUID = Field(default_factory=uuid4)
    isbn: str | None = Field(default=None, min_length=1)
    author: str = Field(min_length=1)
    title: str = Field(min_length=1)
    year: int = Field(ge=1500, le=2030)


class EditionMetadata(EditionDetails):
    """What is known of an edition: the `author` and `title` belong to its work
    (`work_id`; `work_editions` is how many editions the work has, this one
    included), the `place`, `year` and `page_count` to the edition. Each is None if
    it is not known (the metadata fetched from Polona is not always complete). The
    rest is in `EditionDetails`: those of them that cannot be unknown have a default."""

    id: UUID
    work_id: UUID
    work_editions: int = Field(ge=1)
    author: str | None = None
    title: str | None = None
    place: str | None = None
    year: int | None = Field(default=None, ge=1500, le=2030)
    # How many pages the edition has (they are numbered from 0, so the last one is
    # page_count - 1); None until all its pages have been fetched.
    page_count: int | None = Field(default=None, ge=1)


class Page(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    edition_id: UUID
    number: int = Field(ge=0)
    raw_ocr_content: str
    xml_content_corrected: str | None = None
    scan_uri: str | None = None
    ready: bool = False


class TokenMatch(BaseModel):
    """A token of a page's text: `start` to `end` are offsets in the text, counted
    in code points, so text[start:end] is `text`. `suggestion` is what the token
    would be corrected to (the same mistake corrected in it). `sure` is true if the
    suggestion is a correct word (or a legal spelling of the edition); false if it
    is not, so the suggestion is doubtful (a wrong word to another wrong word).
    `before` and `after` are its context: the nearest word before it and the nearest
    word after it, with the signs between them and the token, as they are written
    ("dniu." and "raz"), so that a full stop or a comma next to it does not leave
    nothing to read (empty at the ends of the text, where there is no word)."""

    text: str
    start: int = Field(ge=0)
    end: int = Field(ge=1)
    suggestion: str = Field(min_length=1)
    sure: bool = True
    before: str
    after: str


class TokenOccurrence(BaseModel):
    """A place of a token in the text of a page: the characters `start` to `end`
    (offsets, counted in code points) are `text`. `before` and `after` are its
    context: the nearest word before it and the nearest word after it, with the signs
    between them and the token, as they are written ("dniu." and "raz"), so that a
    full stop or a comma next to it does not leave nothing to read (empty at the ends
    of the text, where there is no word)."""

    start: int = Field(ge=0)
    end: int = Field(ge=1)
    text: str
    before: str
    after: str


class PageTokenOccurrences(BaseModel):
    """The places of a token in one page, in the order of the text."""

    page_number: int = Field(ge=0)
    occurrences: list[TokenOccurrence]


class PageMatches(BaseModel):
    """The tokens of one page that match something, in the order of the text."""

    page_number: int = Field(ge=0)
    tokens: list[TokenMatch]


class MissingHyphen(BaseModel):
    """A word at the end of a line of a page that needs the hyphen the OCR
    dropped: the characters `start` to `end` of the text (offsets, counted in
    code points) are `text`, the word with the sign that was taken for the hyphen,
    if any; it is to become `suggestion`, the word and a hyphen. `next_word` is
    the word that starts the next line, and `joined` the word that the two parts
    make together (the one that was found correct). `ambiguous` is true if both
    parts are correct words on their own, so that it is not sure that the word is
    split."""

    start: int = Field(ge=0)
    end: int = Field(ge=1)
    text: str
    suggestion: str
    next_word: str
    joined: str
    ambiguous: bool = False


class SpellingOccurrence(BaseModel):
    """A place in a page where a spelling is: the characters `start` to `end`
    (offsets in the text, counted in code points) of the page. `before` and `after`
    are its context: the nearest word before it and the nearest word after it, with
    the signs between them and the word, as they are written ("dom." and ", kota"),
    so that a full stop or a comma next to it does not leave nothing to read (empty at
    the ends of the text, where there is no word)."""

    page_number: int = Field(ge=0)
    start: int = Field(ge=0)
    end: int = Field(ge=1)
    before: str
    after: str


class SpellingGroup(BaseModel):
    """A spelling that is flagged and has a substring in it, with how many times it is
    in the edition (`count`) and the first of the places (`occurrences`, a few)."""

    text: str
    count: int = Field(ge=1)
    occurrences: list[SpellingOccurrence]


class SpellingFamily(BaseModel):
    """Flagged spellings that are one word with different endings ("Konwencya",
    "Konwencyi"): the letters they all begin with (`stem`), how many times they are in
    the edition together (`count`), and the `spellings`, the most common first."""

    stem: str
    count: int = Field(ge=1)
    spellings: list[SpellingGroup]


class EntityForm(BaseModel):
    """A form of a named entity in the cases: `text`, and the `cases` it can be in
    ("gen.sg", "dat.pl", ...; "any" if the word has no case: a name that does not
    start with a capital)."""

    text: str
    cases: list[str]


class EntityMatch(BaseModel):
    """A form of a named entity found in the text of a page: the characters `start`
    to `end` (offsets, counted in code points) are `text`. `before` and `after` are
    its context: the nearest word before it and the nearest word after it, with the
    signs between them and the match, as they are written ("dom." and ", kota"), so
    that a full stop or a comma next to it does not leave nothing to read (empty at
    the ends of the text, where there is no word). `sure` is true if the NER model
    also takes it for an entity, with the same label."""

    start: int = Field(ge=0)
    end: int = Field(ge=1)
    text: str
    before: str
    after: str
    sure: bool


class PageEntityMatches(BaseModel):
    """The places of one page where the forms of a named entity are."""

    page_number: int = Field(ge=0)
    matches: list[EntityMatch]


class SimilarEntities(BaseModel):
    """The forms of a named entity that were looked for in an edition, and the
    places that have them, page by page in the order of the pages."""

    label: str
    forms: list[EntityForm]
    pages: list[PageEntityMatches]


class RubbishLine(BaseModel):
    """A line of a page that is OCR rubbish, not text (an ornament read as
    letters): the characters `start` to `end` of the text of the page (offsets,
    counted in code points) are `text`, a whole line. `sure` is false if it has a
    correct word in it, so that it may be text with a lot of punctuation."""

    start: int = Field(ge=0)
    end: int = Field(ge=1)
    text: str
    sure: bool


class PageRubbish(BaseModel):
    """The lines of one page of an edition that are OCR rubbish, in order."""

    page_number: int = Field(ge=0)
    lines: list[RubbishLine]


class PageNumberMatch(BaseModel):
    """A printed page number found in the text of a page: the characters `start`
    to `end` (offsets in the text, counted in code points) are `text`, which is
    what to mark as the page number; `number` is its digits as a number. `context`
    is the start of the line next to it, to see where it is. `fits_sequence` says
    whether the number follows the numbering of the example: the printed number
    is the number of the page less the same offset."""

    page_number: int = Field(ge=0)
    start: int = Field(ge=0)
    end: int = Field(ge=1)
    text: str
    number: int = Field(ge=0)
    context: str = ""
    fits_sequence: bool = True


class SimilarPageNumbers(BaseModel):
    """The page numbers of an edition that are like one that was marked: `example`
    is the marked one, `where` the line of the page it is on (the first or the
    last), and `offset` the number of its page less its printed number, which is
    the same on all the pages of a numbering. `candidates` are the pages that have
    a number like it and have none marked yet, in the order of the pages."""

    example: PageNumberMatch
    where: str
    offset: int
    candidates: list[PageNumberMatch]


class Correction(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    page_id: UUID
    before: str = Field(min_length=1)
    after: str = Field(min_length=1)


class Collection(RootModel[list[UUID]]):
    """A list of unique UUIDs."""

    @field_validator("root")
    @classmethod
    def no_duplicates(cls, value: list[UUID]) -> list[UUID]:
        if len(set(value)) != len(value):
            raise ValueError("collection UUIDs must be unique")
        return value


def _no_spaces(value: str) -> str:
    if any(
        character.isspace() or character.isprintable() is False for character in value
    ):
        raise ValueError(
            "a spelling must not contain spaces, line breaks or control characters"
        )
    return value


# One spelling of a word: not empty, and in one piece. Case matters ("Jey" and
# "jey" are two spellings).
Spelling = Annotated[
    str, Field(min_length=1, max_length=100), AfterValidator(_no_spaces)
]


class LegalSpelling(BaseModel):
    """A spelling that is legal in an edition, although the dictionary does not
    know it (old print uses spellings like "jey" and "tey"). A spelling is
    legal for an edition, not everywhere, and each can be given once.

    We say "legal", not "correct": the dictionary is a modern one, and what was
    correct in the 19th century often is not anymore. We have no better word."""

    edition_id: UUID
    spelling: Spelling


class ExternalEditionSpelling(BaseModel):
    """A spelling that is legal in an external edition (the words of a ready text
    are the legal spellings of its time). Like `LegalSpelling`, but for an
    `ExternalEdition`; each spelling can be given once for an edition."""

    external_edition_id: UUID
    spelling: Spelling
