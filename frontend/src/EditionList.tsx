import { useEffect, useRef, useState } from 'react'
import {
  getEditions,
  searchEditions,
  pageUrl,
  type EditionSearch,
  type EditionsPage,
  DEFAULT_PAGE_NUMBER,
} from './api'
import { editionLabel } from './editionLabel'
import { Loading, PageLoading } from './Loading'
import SearchIcon from './SearchIcon'

/** The page of the list that the address names (?page=, from 1), or the first. */
function listPageFromAddress(): number {
  const value = new URLSearchParams(window.location.search).get('page')
  return value !== null && /^[1-9]\d*$/.test(value) ? Number(value) : 1
}

/** A year of the address (?year_from= or ?year_to=): a number from 1500 to 2030, or none. */
function yearFromAddress(query: URLSearchParams, name: string): string {
  const value = (query.get(name) ?? '').trim()
  return /^\d{4}$/.test(value) && Number(value) >= 1500 && Number(value) <= 2030
    ? value
    : ''
}

/** The search that the address names (?author=, ?title=, ?year_from=, ?year_to=), or none. */
function searchFromAddress(): EditionSearch | null {
  const query = new URLSearchParams(window.location.search)
  const search = {
    author: (query.get('author') ?? '').trim(),
    title: (query.get('title') ?? '').trim(),
    year_from: yearFromAddress(query, 'year_from'),
    year_to: yearFromAddress(query, 'year_to'),
  }
  return search.author || search.title || search.year_from || search.year_to ? search : null
}

/** The address of a page of the list, or of the search, so that a reload shows it. */
function addressOf(search: EditionSearch | null, page: number): string {
  const query = new URLSearchParams()
  if (search?.author) query.set('author', search.author)
  if (search?.title) query.set('title', search.title)
  if (search?.year_from) query.set('year_from', search.year_from)
  if (search?.year_to) query.set('year_to', search.year_to)
  if (page !== 1) query.set('page', String(page))
  const text = query.toString()
  return text ? `/?${text}` : '/'
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'done'; list: EditionsPage }

/**
 * The main page: the editions of the collection as links, 100 on a page, with
 * Previous and Next to move between the pages of the list (above the list and
 * below it). Each link is the address of the first page of its edition.
 *
 * A small search button is in the top right corner, above the title. It shows (and
 * hides) a box with four fields, author and title, and the year from and the year to
 * (rounded, with the name as the placeholder, like the other boxes to write in; round
 * buttons with the yellowish effect, from `review-styled`); each is optional, and
 * "Search" is enabled when any has something in it (and the years are from 1500 to
 * 2030, the first not after the last: if not, the box says so). The editions that are
 * found, only those with a known year, take the place of the list, in the same form
 * and with the same Previous and Next, and "Clear search" brings the whole list back.
 * The search is in the address (?author=&title=&year_from=&year_to=&page=), as the
 * page of the list is.
 */
export default function EditionList() {
  const [number, setNumber] = useState(listPageFromAddress)
  const [search, setSearch] = useState<EditionSearch | null>(searchFromAddress)
  const [state, setState] = useState<State>({ kind: 'loading' })
  // The box of the search: shown or not, and what is typed in its fields (which is
  // not the search before "Search" is clicked)
  const [boxShown, setBoxShown] = useState(search !== null)
  const [author, setAuthor] = useState(search?.author ?? '')
  const [title, setTitle] = useState(search?.title ?? '')
  const [yearFrom, setYearFrom] = useState(search?.year_from ?? '')
  const [yearTo, setYearTo] = useState(search?.year_to ?? '')
  const authorField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let current = true
    ;(search ? searchEditions(search, number) : getEditions(number))
      .then((list) => current && setState({ kind: 'done', list }))
      .catch(
        (error: unknown) =>
          current &&
          setState({
            kind: 'error',
            message: error instanceof Error ? error.message : 'Request failed',
          }),
      )
    return () => {
      current = false
    }
  }, [number, search])

  useEffect(() => {
    if (boxShown) authorField.current?.focus()
  }, [boxShown])

  function show(next: number) {
    window.history.replaceState(null, '', addressOf(search, next))
    setState({ kind: 'loading' })
    setNumber(next)
  }

  // What is wrong with the years typed, if anything (the backend would refuse it)
  const years = [yearFrom, yearTo].map((text) => text.trim())
  const yearProblem = years.some(
    (text) => text !== '' && !(/^\d{4}$/.test(text) && +text >= 1500 && +text <= 2030),
  )
    ? 'A year is a number from 1500 to 2030.'
    : years[0] !== '' && years[1] !== '' && +years[0] > +years[1]
      ? 'The year from is after the year to.'
      : null
  const canSearch =
    (author.trim() !== '' || title.trim() !== '' || years[0] !== '' || years[1] !== '') &&
    yearProblem === null

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!canSearch) return
    const found = {
      author: author.trim(),
      title: title.trim(),
      year_from: years[0],
      year_to: years[1],
    }
    window.history.replaceState(null, '', addressOf(found, 1))
    setState({ kind: 'loading' })
    setNumber(1)
    setSearch(found)
  }

  function clear() {
    setAuthor('')
    setTitle('')
    setYearFrom('')
    setYearTo('')
    window.history.replaceState(null, '', addressOf(null, 1))
    setState({ kind: 'loading' })
    setNumber(1)
    setSearch(null)
  }

  // While the editions of a search come, or if they cannot be had, the search box
  // stays, to try again or to clear the search; the plain list has the whole page.
  if (!search && state.kind === 'error') {
    return <p role="alert">{state.message}</p>
  }
  if (!search && state.kind === 'loading') {
    return <PageLoading>Loading the editions …</PageLoading>
  }

  const list = state.kind === 'done' ? state.list : null
  const items = list?.items ?? []
  const pages = list?.pages
  // Previous and Next with the number of the page: above the list and below it, so
  // that neither the top nor the bottom has to be scrolled to
  const pager = (
    <div className="editions-pages review-styled">
      <button
        type="button"
        aria-label="Previous"
        disabled={number <= 1}
        onClick={() => show(number - 1)}
      >
        &laquo;
      </button>
      <span>
        Page {number} of {Math.max(pages ?? 1, 1)}
      </span>
      <button
        type="button"
        aria-label="Next"
        disabled={number >= (pages ?? 1)}
        onClick={() => show(number + 1)}
      >
        &raquo;
      </button>
    </div>
  )
  return (
    <nav className="editions" aria-label="Editions">
      <div className="editions-tools">
        <button
          type="button"
          className="search-toggle"
          aria-label="Search the editions"
          aria-expanded={boxShown}
          aria-controls="editions-search"
          title="Search by author and title"
          onClick={() => setBoxShown(!boxShown)}
        >
          <SearchIcon />
        </button>
      </div>
      {boxShown && (
        <form
          id="editions-search"
          className="editions-search review-styled"
          role="search"
          aria-label="Search the editions"
          onSubmit={submit}
        >
          <input
            ref={authorField}
            type="text"
            className="styled-input"
            placeholder="Author"
            aria-label="Author"
            value={author}
            maxLength={200}
            autoComplete="off"
            onChange={(event) => setAuthor(event.target.value)}
          />
          <input
            type="text"
            className="styled-input"
            placeholder="Title"
            aria-label="Title"
            value={title}
            maxLength={200}
            autoComplete="off"
            onChange={(event) => setTitle(event.target.value)}
          />
          <div className="editions-search-years">
            <input
              type="number"
              className="styled-input"
              placeholder="Year from"
              aria-label="Year from"
              value={yearFrom}
              min={1500}
              max={2030}
              autoComplete="off"
              onChange={(event) => setYearFrom(event.target.value)}
            />
            <input
              type="number"
              className="styled-input"
              placeholder="Year to"
              aria-label="Year to"
              value={yearTo}
              min={1500}
              max={2030}
              autoComplete="off"
              onChange={(event) => setYearTo(event.target.value)}
            />
          </div>
          {yearProblem && (
            <p className="editions-search-problem" role="status">
              {yearProblem}
            </p>
          )}
          <div className="editions-search-buttons">
            {search && (
              <button type="button" onClick={clear}>
                Clear search
              </button>
            )}
            <button type="submit" disabled={!canSearch}>
              Search
            </button>
          </div>
        </form>
      )}
      <h1>Editions</h1>
      {search && state.kind === 'loading' && <Loading>Searching …</Loading>}
      {search && state.kind === 'error' && <p role="alert">{state.message}</p>}
      {search && list && (
        <p className="editions-found" role="status">
          {list.total === 0
            ? 'No edition found.'
            : `${list.total} ${list.total === 1 ? 'edition' : 'editions'} found.`}
        </p>
      )}
      {pager}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <a href={pageUrl(item.id, DEFAULT_PAGE_NUMBER)}>{editionLabel(item)}</a>
          </li>
        ))}
      </ul>
      {pager}
      <p className="art-credit">
        Albrecht Dürer, <em>The Four Horsemen</em>, 1498, woodcut (detail). National Gallery
        of Art, Washington. CC0.
      </p>
    </nav>
  )
}
