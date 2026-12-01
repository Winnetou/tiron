import type { Entity } from './entities'
import type { Word } from './segments'
import type { SectionKind, TextSelection } from './sections'

export const DEFAULT_PAGE_NUMBER = 0

/** Response of GET /editions/{edition_id}/pages/{number} (PageView). */
export interface Page {
  id: string
  edition_id: string
  number: number
  scan_uri: string | null
  ready: boolean
  /**
   * The page's TEI XML (the backend's xml_content_corrected). The raw OCR text
   * never reaches the frontend. Don't show the XML: turn it into text with
   * teiToText.
   */
  content: string
}

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * The path of a page: on the backend, and on the frontend too, so the address
 * of a page in the browser names its edition and its number, as the endpoint does.
 */
export const pageUrl = (editionId: string, number: number) =>
  `/editions/${editionId}/pages/${number}`

/**
 * The edition and the page number in a path like /editions/{uuid}/pages/{number}
 * (the one `pageUrl` makes); null for any other path.
 */
export function pageFromPath(
  pathname: string,
): { editionId: string; number: number } | null {
  const match = /^\/editions\/([^/]+)\/pages\/(\d+)\/?$/.exec(pathname)
  return match ? { editionId: match[1], number: Number(match[2]) } : null
}

/**
 * Sent on `window` when the backend says that a login is needed (401): no session
 * (the user never logged in, or the session has run out). The app shows the login
 * page then. The login itself does not send it: a wrong password is 401 too, and
 * it is answered on the login page.
 */
export const LOGIN_REQUIRED = 'tiron:login-required'

export const LOGIN_URL = '/auth/login'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await (init ? fetch(url, init) : fetch(url))
  if (!response.ok) {
    if (response.status === 401 && url !== LOGIN_URL) {
      window.dispatchEvent(new Event(LOGIN_REQUIRED))
    }
    let detail = response.statusText
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      // body was not JSON; keep the status text
    }
    throw new ApiError(response.status, detail)
  }
  return response.json()
}

/**
 * Calls POST /auth/login: the answer has the session cookie (the browser keeps it,
 * the page's scripts cannot read it). Rejects with an ApiError if the username or the
 * password is wrong (401, message "Wrong username or password").
 */
export function login(username: string, password: string): Promise<{ username: string }> {
  return request<{ username: string }>(LOGIN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
}

/** An edition of the collection: its id and the metadata of its book, if known. */
export interface EditionItem {
  id: string
  author: string | null
  title: string | null
}

/** A page of the collection: GET /editions, 100 editions on a page. */
export interface EditionsPage {
  items: EditionItem[]
  total: number | null
  /** The number of this page, from 1. */
  page: number | null
  size: number | null
  /** How many pages the collection has. */
  pages: number | null
}

/** Calls GET /editions?page=: the editions of the collection, with their authors and titles. */
export function getEditions(page: number = 1): Promise<EditionsPage> {
  return request<EditionsPage>(`/editions?page=${page}`)
}

/**
 * What the editions are searched for: the author, the title and the years, each of
 * them optional, but not all blank. The years are the text of a number from 1500 to
 * 2030: `year_from` is the first year, `year_to` the last (both are included), and
 * only editions with a known year are found.
 */
export interface EditionSearch {
  author: string
  title: string
  year_from: string
  year_to: string
}

/**
 * Calls GET /editions/search?author=&title=&year_from=&year_to=&page=: the editions
 * of the collection that have that author and/or title and are from those years, in
 * the form of `getEditions`. A blank one is left out of the request, which needs at
 * least one.
 */
export function searchEditions(
  { author, title, year_from, year_to }: EditionSearch,
  page: number = 1,
): Promise<EditionsPage> {
  const query = new URLSearchParams()
  if (author.trim()) query.set('author', author.trim())
  if (title.trim()) query.set('title', title.trim())
  if (year_from.trim()) query.set('year_from', year_from.trim())
  if (year_to.trim()) query.set('year_to', year_to.trim())
  query.set('page', String(page))
  return request<EditionsPage>(`/editions/search?${query}`)
}

/** Calls GET /editions/{editionId}/pages/{number}. */
export function getPage(
  editionId: string,
  number: number = DEFAULT_PAGE_NUMBER,
): Promise<Page> {
  return request<Page>(pageUrl(editionId, number))
}

/** The only things of a page that can be edited. */
export interface PageChanges {
  xml_content_corrected?: string
  ready?: boolean
}

/** Calls PATCH /editions/{editionId}/pages/{number}; returns the updated page. */
export function updatePage(
  editionId: string,
  number: number,
  changes: PageChanges,
): Promise<Page> {
  return request<Page>(pageUrl(editionId, number), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  })
}

/**
 * Calls POST /tei/text: the backend validates the TEI XML and returns just its
 * text. The backend is the only judge of whether the XML is correct, so a bad
 * document rejects with an ApiError whose message is the backend's reason.
 */
export async function teiToText(xml: string): Promise<string> {
  const { text } = await request<{ text: string }>('/tei/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ xml }),
  })
  return text
}

/** A section marked in the XML: its place in the text, and its tags. */
export interface SectionSpan {
  /** Offsets in the text, in code points (as the backend counts). */
  start: number
  end: number
  /** The tags as written in the XML, e.g. `<note n="1">` and `</note>`. */
  open: string
  close: string
}

/**
 * Calls POST /tei/sections: the backend lists the sections that are marked in
 * the XML (headers, footers, page numbers, the table of contents, notes and
 * note groups) with where they are in the text and what their tags are, so that
 * the structure view can show them. The frontend does not read the XML itself.
 */
export async function teiSections(xml: string): Promise<SectionSpan[]> {
  const { sections } = await request<{ sections: SectionSpan[] }>(
    '/tei/sections',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xml }),
    },
  )
  return sections
}

/**
 * Calls POST /tei/entities: the named entities that are marked in the XML (the
 * elements `tagEntity` makes, whoever put them there), with where they are in
 * the text, like the entities that the recognition finds. The frontend does not
 * read the XML itself.
 */
export async function teiEntities(xml: string): Promise<Entity[]> {
  const { entities } = await request<{ entities: Entity[] }>('/tei/entities', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ xml }),
  })
  return entities
}

/**
 * Calls POST /ner: the backend finds the named entities (people, places,
 * organisations, dates, ...) in a plain text. Each has the character offsets
 * `start` and `end` in the text that was sent.
 */
export async function recognizeEntities(text: string): Promise<Entity[]> {
  const { entities } = await request<{ entities: Entity[] }>('/ner', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  })
  return entities
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/entities: the backend puts
 * the entity inside a `label` element (<persName>, <placeName>, <date>, ...) in
 * the XML of the page, saves it, and returns the updated page. The frontend
 * only says which stretch of the text it is (the offsets it got from /ner);
 * finding the place in the XML is the backend's job.
 */
export function tagEntity(
  editionId: string,
  number: number,
  entity: Entity,
  label: string,
): Promise<Page> {
  return request<Page>(`${pageUrl(editionId, number)}/entities`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start: entity.start,
      end: entity.end,
      text: entity.text,
      label,
    }),
  })
}

/**
 * Calls POST /spellcheck/suggestions: the best replacements for the misspelled
 * word of `text` at `start` to `end`, closest first (at most three). The backend
 * gives none for a word at the start or the end of a line, as it may be a part of a
 * word that is split over two lines, nor for a word that is spelled correctly.
 */
export async function getSpellingSuggestions(
  text: string,
  word: { start: number; end: number },
  editionId?: string,
): Promise<string[]> {
  const { suggestions } = await request<{ suggestions: string[] }>(
    '/spellcheck/suggestions',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        start: word.start,
        end: word.end,
        ...(editionId === undefined ? {} : { edition_id: editionId }),
      }),
    },
  )
  return suggestions
}

/**
 * Calls POST /spellcheck: the backend lists every word of a plain text, with
 * its character offsets and whether it is spelled correctly. The backend alone
 * decides what a word is. With the edition the text is from, the spellings that
 * were made legal in that edition count as correct. With the XML the text is of,
 * the words in a quotation in another language, and in a `bibl` or a `ref` (marked
 * in the NER view), are not checked.
 */
export async function spellcheck(
  text: string,
  editionId?: string,
  xml?: string,
): Promise<Word[]> {
  const { words } = await request<{ words: Word[] }>('/spellcheck', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      ...(editionId === undefined ? {} : { edition_id: editionId }),
      // the XML the text is of: a quotation in another language is not Polish,
      // so the backend does not check it
      ...(xml === undefined ? {} : { xml }),
    }),
  })
  return words
}

/**
 * Calls POST /editions/{editionId}/legal-spellings: the backend records that a
 * spelling is legal in the edition, although the dictionary does not know it.
 * We say "legal", not "correct": the dictionary is a modern one, and what was
 * correct in the 19th century often is not anymore. We have no better word.
 * Sending one that is already recorded is fine.
 */
export async function addLegalSpelling(
  editionId: string,
  spelling: string,
): Promise<void> {
  await request<unknown>(`/editions/${editionId}/legal-spellings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ spelling }),
  })
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/corrections: the backend
 * replaces the word with `after` in the XML of the page, saves it and records
 * the correction (before -> after), and returns the updated page. Like for
 * entities, the frontend only gives the word's offsets and the new text.
 */
/**
 * Calls POST /editions/{editionId}/pages/{number}/tokens: the backend puts a text
 * token that the OCR missed at `position` of the page's text (between two
 * characters), in the XML, and returns the updated page. No correction is
 * recorded for it. With `newLine` the token is put on a line of its own, above
 * the line that starts at `position`.
 */
export function addToken(
  editionId: string,
  number: number,
  position: number,
  text: string,
  newLine = false,
): Promise<Page> {
  return request<Page>(`${pageUrl(editionId, number)}/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // with `new_line` the text is a line of its own, above the line that starts at
    // `position` (0: above the first line of the page)
    body: JSON.stringify({ position, text, ...(newLine ? { new_line: true } : {}) }),
  })
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/joins: the backend removes the
 * spaces between `words` (the OCR split a word in two: "abso lutely") in the XML
 * of the page, and returns the updated page. No correction is recorded for it.
 */
export function joinTokens(
  editionId: string,
  number: number,
  words: Word[],
): Promise<Page> {
  return request<Page>(`${pageUrl(editionId, number)}/joins`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start: words[0].start,
      end: words[words.length - 1].end,
      text: words.map((word) => word.text).join(' '),
    }),
  })
}

/** A token of a page's text that has the mistake of a correction (TokenMatch). */
export interface TokenMatch {
  text: string
  /** Offsets in the text of the page, counted in code points. */
  start: number
  end: number
  /** The token with the mistake corrected: what a correction of it would be. */
  suggestion: string
  /**
   * False if the suggestion is not a correct word (or a legal spelling) either:
   * a wrong word to another wrong one, so it is doubtful.
   */
  sure: boolean
  /**
   * Its context: the nearest word before it and the nearest word after it, with
   * the signs between them and the token, as they are written.
   */
  before: string
  after: string
}

/** The tokens of one page of the edition that have the mistake (PageMatches). */
export interface PageMatches {
  page_number: number
  tokens: TokenMatch[]
}

/**
 * Calls GET /editions/{editionId}/similar-misspellings: the backend finds the
 * places of the edition that have the same OCR mistake as a correction of
 * `incorrect` to `corrected`, page by page, with the token's offsets and what it
 * would be corrected to. Nothing is changed.
 */
export function getSimilarMisspellings(
  editionId: string,
  incorrect: string,
  corrected: string,
): Promise<PageMatches[]> {
  const query = new URLSearchParams({
    incorrect_spelling: incorrect,
    corrected_spelling: corrected,
  })
  return request<PageMatches[]>(
    `/editions/${editionId}/similar-misspellings?${query}`,
  )
}

/** A printed page number found in the text of a page (PageNumberMatch). */
export interface PageNumberMatch {
  page_number: number
  /** What to mark: offsets in the text of the page, counted in code points. */
  start: number
  end: number
  text: string
  /** The digits of the printed number, as a number. */
  number: number
  /** The start of the line next to it, to see where it is. */
  context: string
  /** Does it follow the numbering of the example (page less number is the same)? */
  fits_sequence: boolean
}

/** The page numbers of an edition that are like a marked one (SimilarPageNumbers). */
export interface SimilarPageNumbers {
  example: PageNumberMatch
  /** The line of the page the number is on: the first or the last. */
  where: string
  /** The page of the example less its printed number: the same for a numbering. */
  offset: number
  candidates: PageNumberMatch[]
}

/**
 * Calls GET /editions/{editionId}/pages/{number}/similar-page-numbers: the backend
 * takes the page number that is marked on that page as an example, and lists the
 * pages of the edition that have a number like it on the same line and none
 * marked yet, with what to mark in each. Nothing is changed.
 */
export function getSimilarPageNumbers(
  editionId: string,
  number: number,
): Promise<SimilarPageNumbers> {
  return request<SimilarPageNumbers>(
    `${pageUrl(editionId, number)}/similar-page-numbers`,
  )
}

/** A place of a token in the text of a page (TokenOccurrence). */
export interface TokenOccurrence {
  /** Offsets in the text of the page, counted in code points. */
  start: number
  end: number
  text: string
  /** The token before it and the one after it: its context. */
  before: string
  after: string
}

/** The places of a token in one page (PageTokenOccurrences). */
export interface PageTokenOccurrences {
  page_number: number
  occurrences: TokenOccurrence[]
}

/**
 * Calls GET /editions/{editionId}/token-occurrences: the backend finds every place
 * of the token in the whole edition, exactly (whole tokens, the case counts),
 * whether the spell check flags it or not, each with the tokens around it. Nothing
 * is changed. Something that is not a single token is refused with the reason.
 */
export function getTokenOccurrences(
  editionId: string,
  token: string,
): Promise<PageTokenOccurrences[]> {
  const query = new URLSearchParams({ token })
  return request<PageTokenOccurrences[]>(
    `/editions/${editionId}/token-occurrences?${query}`,
  )
}

/** A place in a page where a spelling is (SpellingOccurrence). */
export interface SpellingOccurrence {
  page_number: number
  /** Offsets in the text of the page, counted in code points. */
  start: number
  end: number
  /** The token before it and the one after it: its context. */
  before: string
  after: string
}

/** A flagged spelling that has a substring in it, with its places (SpellingGroup). */
export interface SpellingGroup {
  text: string
  /** How many times it is in the edition. */
  count: number
  /** The first of the places: a few, not all of them. */
  occurrences: SpellingOccurrence[]
}

/**
 * Calls GET /editions/{editionId}/spelling-chunk-matches: the backend finds the
 * words of the whole edition that the spell check flags and that have the substring
 * (`core` with each of the `endings`: `cy` and `a`, `i` is `cya` and `cyi`) in
 * them, each once, with how many times it is there and its first places. Nothing
 * is changed. A substring that cannot be looked for is refused with the reason.
 */
export function getSpellingChunkMatches(
  editionId: string,
  core: string,
  endings: string[],
): Promise<SpellingGroup[]> {
  const query = new URLSearchParams({ core })
  for (const ending of endings) query.append('ending', ending)
  return request<SpellingGroup[]>(
    `/editions/${editionId}/spelling-chunk-matches?${query}`,
  )
}

/** Flagged spellings that are one word with different endings (SpellingFamily). */
export interface SpellingFamily {
  /** The letters they all begin with, in lower case. */
  stem: string
  /** How many times they are in the edition together. */
  count: number
  /** The spellings, the most common first. */
  spellings: SpellingGroup[]
}

/**
 * Calls GET /editions/{editionId}/bulk-spelling-check: the backend checks the
 * spelling of the whole edition (leaving out the first and the last word of each
 * line) and answers with the flagged spellings that are there more than three times,
 * in families of one word with different endings, the most common first. Nothing is
 * changed.
 */
export function getBulkSpellingCheck(editionId: string): Promise<SpellingFamily[]> {
  return request<SpellingFamily[]>(`/editions/${editionId}/bulk-spelling-check`)
}

/** A form of a named entity in the cases (EntityForm). */
export interface EntityForm {
  text: string
  /** The cases it can be in ("gen.sg", ...); "any" if it has no case. */
  cases: string[]
}

/** A form of a named entity found in the text of a page (EntityMatch). */
export interface EntityMatch {
  /** What to mark: offsets in the text of the page, counted in code points. */
  start: number
  end: number
  text: string
  /** The token before it and the one after it: its context. */
  before: string
  after: string
  /** The NER model also takes it for an entity, with the same label. */
  sure: boolean
}

/** The places of one page that have a form of the entity (PageEntityMatches). */
export interface PageEntityMatches {
  page_number: number
  matches: EntityMatch[]
}

/** The forms of an entity that were looked for in an edition, and where they are. */
export interface SimilarEntities {
  label: string
  forms: EntityForm[]
  pages: PageEntityMatches[]
}

/**
 * Calls GET /editions/{editionId}/similar-entities: the backend makes the forms in
 * the cases of the named entity `text` (marked as `label`) and finds them in the
 * pages of the whole edition, each with its context. Nothing is changed.
 */
export function getSimilarEntities(
  editionId: string,
  text: string,
  label: string,
): Promise<SimilarEntities> {
  const query = new URLSearchParams({ text, label })
  return request<SimilarEntities>(`/editions/${editionId}/similar-entities?${query}`)
}

/** A line of a page that is OCR rubbish, not text (RubbishLine). */
export interface RubbishLine {
  /** The whole line: offsets in the text of the page, counted in code points. */
  start: number
  end: number
  text: string
  /** False if the line has a correct word in it: it may be text with punctuation. */
  sure: boolean
}

/** The rubbish lines of one page of an edition (PageRubbish). */
export interface PageRubbish {
  page_number: number
  lines: RubbishLine[]
}

/**
 * Calls GET /editions/{editionId}/rubbish-lines: the backend finds the lines of
 * the whole edition that are OCR rubbish (an ornament read as letters and signs),
 * page by page, with the offsets of each. Nothing is changed.
 */
export function getRubbishLines(editionId: string): Promise<PageRubbish[]> {
  return request<PageRubbish[]>(`/editions/${editionId}/rubbish-lines`)
}

/** The page after a line was removed, and how many characters of its text went. */
export interface LineRemoved {
  page: Page
  removed: number
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/line-removals: the backend
 * removes the whole `line` (and its line break) from the XML of the page. The
 * answer is the updated page and how many characters of the text went, to move
 * the offsets of what follows by. No correction is recorded for it.
 */
export function removeLine(
  editionId: string,
  number: number,
  line: Pick<RubbishLine, 'start' | 'end' | 'text'>,
): Promise<LineRemoved> {
  return request<LineRemoved>(`${pageUrl(editionId, number)}/line-removals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ start: line.start, end: line.end, text: line.text }),
  })
}

/** A line end of a page where the OCR dropped a hyphen (MissingHyphen). */
export interface MissingHyphen {
  /** What to replace: offsets in the text of the page, counted in code points. */
  start: number
  end: number
  /** The word at the end of the line, with the sign taken for the hyphen, if any. */
  text: string
  /** The word and a hyphen: what `text` is to become. */
  suggestion: string
  /** The word that starts the next line. */
  next_word: string
  /** The word that the two parts make together (the one that was found correct). */
  joined: string
  /** Both parts are correct words on their own: it is not sure the word is split. */
  ambiguous: boolean
}

/**
 * Calls GET /editions/{editionId}/pages/{number}/missing-hyphens: the backend finds
 * the line ends of that page where a hyphen of a split word is missing. Nothing is
 * changed.
 */
export function getMissingHyphens(
  editionId: string,
  number: number,
): Promise<MissingHyphen[]> {
  return request<MissingHyphen[]>(`${pageUrl(editionId, number)}/missing-hyphens`)
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/hyphens: the backend puts the
 * hyphens back at the places, all at once (all or none), and returns the updated
 * page. The offsets are those of the page as the client saw it.
 */
export function putHyphensBack(
  editionId: string,
  number: number,
  hyphens: MissingHyphen[],
): Promise<Page> {
  return request<Page>(`${pageUrl(editionId, number)}/hyphens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fixes: hyphens.map((hyphen) => ({
        start: hyphen.start,
        end: hyphen.end,
        before: hyphen.text,
        after: hyphen.suggestion,
      })),
    }),
  })
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/line-splits: the backend turns
 * the space between `words` (two neighbouring words of one line) into a line
 * break in the XML of the page, and returns the updated page. No correction is
 * recorded for it.
 */
export function splitLine(
  editionId: string,
  number: number,
  words: Word[],
): Promise<Page> {
  return request<Page>(`${pageUrl(editionId, number)}/line-splits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start: words[0].start,
      end: words[words.length - 1].end,
      text: words.map((word) => word.text).join(' '),
    }),
  })
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/line-joins: the backend removes
 * the line break between `words` (the last word of a line and the first one of
 * the next line) in the XML of the page, or the empty line between two
 * paragraphs (which becomes a line break), and returns the updated page. No
 * correction is recorded for it. `pageText` is the text the offsets are in.
 */
export function joinLines(
  editionId: string,
  number: number,
  words: Word[],
  pageText: string,
): Promise<Page> {
  const start = words[0].start
  const end = words[words.length - 1].end
  return request<Page>(`${pageUrl(editionId, number)}/line-joins`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start,
      end,
      // the two words with what is between them: a line break, or an empty line
      text: Array.from(pageText).slice(start, end).join(''),
    }),
  })
}

export function correctWord(
  editionId: string,
  number: number,
  word: Word,
  after: string,
): Promise<Page> {
  return request<Page>(`${pageUrl(editionId, number)}/corrections`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start: word.start,
      end: word.end,
      before: word.text,
      after,
    }),
  })
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/continued-words: the backend
 * corrects a word that goes on in the next line as one word. `first` is the last
 * word of a line, which becomes `firstAfter` and the hyphen of the split (one
 * hyphen, whether or not it is in `firstAfter`), and `second` is the first word
 * of the next line, which becomes `secondAfter`. One correction is recorded: the
 * two words as they were, joined, to the corrected ones, joined (no hyphen). The
 * updated page is returned.
 */
export function correctContinuedWord(
  editionId: string,
  number: number,
  first: Word,
  second: Word,
  firstAfter: string,
  secondAfter: string,
): Promise<Page> {
  return request<Page>(`${pageUrl(editionId, number)}/continued-words`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      first: {
        start: first.start,
        end: first.end,
        before: first.text,
        after: `${firstAfter.replace(/-+$/, '')}-`,
      },
      second: {
        start: second.start,
        end: second.end,
        before: second.text,
        after: secondAfter,
      },
    }),
  })
}

/**
 * Calls POST /editions/{editionId}/pages/{number}/sections: the backend marks
 * the selected text as a section of the page (a header, a footer, the page
 * number or the table of contents) in the XML of the page, saves it, and returns
 * the updated page. The frontend only says which stretch of the text it is and
 * which section; the backend finds the place in the XML and chooses the TEI
 * element.
 */
export function markSection(
  editionId: string,
  number: number,
  selection: TextSelection,
  section: SectionKind,
  n?: string,
  lang?: string,
): Promise<Page> {
  return request<Page>(`${pageUrl(editionId, number)}/sections`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start: selection.start,
      end: selection.end,
      text: selection.text,
      section,
      // the number of a note, if given: <note n="1">
      ...(n ? { n } : {}),
      // the language of a quotation: <quote xml:lang="la">
      ...(lang ? { lang } : {}),
    }),
  })
}

/** What kind of work an edition is (the backend's LiteratureType). */
export const LITERATURE_TYPES = [
  'NOVEL',
  'NOVELLA',
  'SHORT_STORY',
  'EPIC_POETRY',
  'POETRY',
  'PLAY',
  'ESSAY',
  'MEMOIR',
  'AUTOBIOGRAPHY',
  'BIOGRAPHY',
  'LETTERS',
  'DIARY',
  'FOLKTALE',
  'FAIRY_TALE',
  'MYTHOLOGY',
  'HANDBOOK',
  'TEXTBOOK',
  'SCHOLARLY_WORK',
  'REFERENCE_WORK',
  'RELIGIOUS_TEXT',
  'HISTORICAL_DOCUMENT',
  'ANTHOLOGY',
  'COLLECTION',
  'SELF_HELP',
  'JOKE_COLLECTION',
  'TECHNICAL_MANUAL',
  'COOKBOOK',
  'GRAPHIC_NOVEL',
  'OTHER',
] as const
export type LiteratureType = (typeof LITERATURE_TYPES)[number]

/** Why the content of an edition is flagged (the backend's FlaggedReason). */
export const FLAGGED_REASONS = [
  'RACIST',
  'ANTISEMITIC',
  'EXTREME_POLITICS',
  'VIOLENCE',
  'ADULT_CONTENT',
] as const
export type FlaggedReason = (typeof FLAGGED_REASONS)[number]

/**
 * A language that an edition can be translated from (the backend's
 * TranslationLanguage): its ISO 639-3 code and its name. The living ones first, then
 * the dead and historical ones.
 */
export const LIVING_LANGUAGES = [
  { code: 'eng', name: 'English' },
  { code: 'fra', name: 'French' },
  { code: 'deu', name: 'German' },
  { code: 'spa', name: 'Spanish' },
  { code: 'ita', name: 'Italian' },
  { code: 'por', name: 'Portuguese' },
  { code: 'nld', name: 'Dutch' },
  { code: 'rus', name: 'Russian' },
  { code: 'pol', name: 'Polish' },
  { code: 'ces', name: 'Czech' },
  { code: 'swe', name: 'Swedish' },
  { code: 'nor', name: 'Norwegian' },
  { code: 'dan', name: 'Danish' },
  { code: 'fin', name: 'Finnish' },
  { code: 'tur', name: 'Turkish' },
  { code: 'ara', name: 'Arabic' },
  { code: 'heb', name: 'Hebrew' },
  { code: 'fas', name: 'Persian' },
  { code: 'hin', name: 'Hindi' },
  { code: 'ben', name: 'Bengali' },
  { code: 'urd', name: 'Urdu' },
  { code: 'tam', name: 'Tamil' },
  { code: 'zho', name: 'Chinese' },
  { code: 'jpn', name: 'Japanese' },
  { code: 'kor', name: 'Korean' },
  { code: 'vie', name: 'Vietnamese' },
  { code: 'tha', name: 'Thai' },
  { code: 'ind', name: 'Indonesian' },
  { code: 'msa', name: 'Malay' },
  { code: 'swa', name: 'Swahili' },
] as const

export const HISTORICAL_LANGUAGES = [
  { code: 'grc', name: 'Ancient Greek' },
  { code: 'lat', name: 'Latin' },
  { code: 'ang', name: 'Old English' },
  { code: 'enm', name: 'Middle English' },
  { code: 'fro', name: 'Old French' },
  { code: 'non', name: 'Old Norse' },
  { code: 'got', name: 'Gothic' },
  { code: 'san', name: 'Sanskrit' },
  { code: 'pli', name: 'Pali' },
  { code: 'sux', name: 'Sumerian' },
  { code: 'akk', name: 'Akkadian' },
  { code: 'egy', name: 'Ancient Egyptian' },
  { code: 'hbo', name: 'Biblical Hebrew' },
  { code: 'chu', name: 'Church Slavonic' },
  { code: 'xcl', name: 'Classical Armenian' },
] as const

export type TranslationLanguage =
  | (typeof LIVING_LANGUAGES)[number]['code']
  | (typeof HISTORICAL_LANGUAGES)[number]['code']

/**
 * What is known of an edition (EditionMetadata); null is not known. The author and
 * title are those of its work, which `work_editions` editions have (this one too);
 * the place and year are those of the edition.
 */
export interface EditionMetadata {
  id: string
  work_id: string
  work_editions: number
  author: string | null
  title: string | null
  place: string | null
  year: number | null
  /** The pages are numbered from 0, so the last is page_count - 1; null if not known yet. */
  page_count: number | null
  /** Whether the edition has a text (it is not only pictures). */
  contains_text: boolean
  /** Whether the content is flagged; flagged_reason then says why. */
  flagged_content: boolean
  flagged_reason: FlaggedReason | null
  work_type: LiteratureType
  /** Whether it is a translation; the three that follow are then known. */
  is_translation: boolean
  /** The ISO 639-3 code of a TranslationLanguage, like "deu". */
  original_language: TranslationLanguage | null
  original_title: string | null
  translator: string | null
}

/** The fields of EditionMetadata that PATCH can change. */
export type EditionMetadataChanges = Partial<
  Pick<
    EditionMetadata,
    | 'author'
    | 'title'
    | 'place'
    | 'year'
    | 'contains_text'
    | 'flagged_content'
    | 'flagged_reason'
    | 'work_type'
    | 'is_translation'
    | 'original_language'
    | 'original_title'
    | 'translator'
  >
>

/** Calls GET /editions/{editionId}/metadata. */
export function getEditionMetadata(editionId: string): Promise<EditionMetadata> {
  return request<EditionMetadata>(`/editions/${editionId}/metadata`)
}

/**
 * Calls PATCH /editions/{editionId}/metadata: the backend changes the fields that
 * are given (null clears one) and answers with the metadata as it is now. The author
 * and title are changed in the edition's work, the rest in the edition. The four that
 * cannot be unknown (contains_text, flagged_content, work_type, is_translation) are
 * never null.
 */
export function updateEditionMetadata(
  editionId: string,
  fields: EditionMetadataChanges,
): Promise<EditionMetadata> {
  return request<EditionMetadata>(`/editions/${editionId}/metadata`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
}
