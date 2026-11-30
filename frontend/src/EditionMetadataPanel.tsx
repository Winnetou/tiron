import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  FLAGGED_REASONS,
  HISTORICAL_LANGUAGES,
  LITERATURE_TYPES,
  LIVING_LANGUAGES,
  getEditionMetadata,
  updateEditionMetadata,
  type EditionMetadata,
  type EditionMetadataChanges,
} from './api'
import { Loading } from './Loading'

/**
 * The places that most of the editions are from: the big cities of Poland of the
 * 19th century and after. The place stays a free text; these are only suggested
 * (the browser lists them when the field is clicked, and those that fit what has
 * been typed as it is typed).
 */
const COMMON_PLACES = [
  'Warszawa',
  'Łódź',
  'Lwów',
  'Poznań',
  'Kraków',
  'Wilno',
  'Bydgoszcz',
  'Częstochowa',
  'Katowice',
  'Sosnowiec',
  'Chorzów',
  'Lublin',
  'Gdynia',
  'Białystok',
  'Kalisz',
]

type Loaded =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'done'; saved: EditionMetadata }

/** The fields as the user writes them: text (the year, the reason and the type too),
 * and the three that are yes or no. */
interface Fields {
  author: string
  title: string
  place: string
  year: string
  contains_text: boolean
  flagged_content: boolean
  flagged_reason: string
  work_type: string
  is_translation: boolean
  original_language: string
  original_title: string
  translator: string
}

const EMPTY: Fields = {
  author: '',
  title: '',
  place: '',
  year: '',
  contains_text: true,
  flagged_content: false,
  flagged_reason: '',
  work_type: 'OTHER',
  is_translation: false,
  original_language: '',
  original_title: '',
  translator: '',
}

/**
 * What the fields come to: the reason is only for flagged content, and the original
 * language, title and translator only for a translation. Where it does not apply, a
 * field is inactive and empty (it is cleared when the metadata is saved).
 */
function settled(fields: Fields): Fields {
  return {
    ...fields,
    flagged_reason: fields.flagged_content ? fields.flagged_reason : '',
    original_language: fields.is_translation ? fields.original_language : '',
    original_title: fields.is_translation ? fields.original_title : '',
    translator: fields.is_translation ? fields.translator : '',
  }
}

const fieldsOf = (metadata: EditionMetadata): Fields =>
  settled({
    author: metadata.author ?? '',
    title: metadata.title ?? '',
    place: metadata.place ?? '',
    year: metadata.year === null ? '' : String(metadata.year),
    contains_text: metadata.contains_text,
    flagged_content: metadata.flagged_content,
    flagged_reason: metadata.flagged_reason ?? '',
    work_type: metadata.work_type,
    is_translation: metadata.is_translation,
    original_language: metadata.original_language ?? '',
    original_title: metadata.original_title ?? '',
    translator: metadata.translator ?? '',
  })

/** "SHORT_STORY" as "Short story". */
const labelOf = (value: string) =>
  value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ')

/** What is required and missing, by what the fields come to (see `settled`). */
function missingOf(now: Fields): string[] {
  const missing: string[] = []
  if (!now.work_type) missing.push('type of work')
  if (now.flagged_content && !now.flagged_reason) missing.push('reason')
  if (now.is_translation) {
    if (!now.original_language.trim()) missing.push('original language')
    if (!now.original_title.trim()) missing.push('original title')
    if (!now.translator.trim()) missing.push('translator')
  }
  return missing
}

/** How long "Saved" is shown before the panel closes itself. */
const SAVED_SHOWN_MS = 1000

interface SectionProps {
  /** The name of the section (its legend). */
  name: string
  /** The yes or no field that the section is about, which stays in view when it is collapsed. */
  checkbox: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}

/**
 * A section of the panel that can be collapsed. Its checkbox is always in view, in the
 * row with the button that shows and hides the rest of the section (which stays in the
 * page, hidden, so that what is typed in it is not lost).
 */
function Section({ name, checkbox, open, onToggle, children }: SectionProps) {
  const body = `metadata-section-${name.toLowerCase().replaceAll(' ', '-')}`
  return (
    <fieldset className="metadata-group">
      <legend>{name}</legend>
      <div className="metadata-section-head">
        {checkbox}
        <button
          type="button"
          className="metadata-section-toggle"
          aria-expanded={open}
          aria-controls={body}
          aria-label={`${open ? 'Hide' : 'Show'} ${name.toLowerCase()}`}
          onClick={onToggle}
        >
          {open ? '▾' : '▸'}
        </button>
      </div>
      <div id={body} hidden={!open}>
        {children}
      </div>
    </fieldset>
  )
}

const FIRST_YEAR = 1500
const LAST_YEAR = 2030
/** The year that the list is opened at when none is known: the likeliest one. */
const LIKELY_YEAR = 1900
const YEARS = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i)

interface Props {
  editionId: string
  /** Told what is known of the edition once it was saved (for what shows it). */
  onSaved?: (metadata: EditionMetadata) => void
  onClose: () => void
}

/**
 * The panel where what is known of the edition is edited, for when what was fetched
 * from Polona is not complete (`GET` and `PATCH /editions/{id}/metadata`). It has two
 * parts: the work, its author and title (the work is the book, and the editions that
 * share it have the change too, which the panel says), and the edition itself, its
 * place and year, and what kind of work it is, whether it has a text, whether its
 * content is flagged (and why), and whether it is a translation (from which language,
 * of what title, by whom). Save sends the fields that were changed; an empty one clears
 * it.
 *
 * After a save the panel says "Saved" and closes itself a moment later (not if a
 * field is changed meanwhile). The flags of the content and the translation are
 * sections that can be collapsed: each is collapsed while its box is not ticked, and
 * opens when it is.
 *
 * The fields depend on one another: the reason is active, and required, only when the
 * content is flagged; the original language, title and translator are active, and
 * required, only for a translation; the type of work is always required (it has no
 * empty choice). Save waits until what is required is there. A field that is inactive
 * is cleared when it is saved. The original language is picked from a list (the
 * living languages, then the dead and historical ones). The backend is the judge of
 * the rest (the year is picked from 1500 to 2030, and the list opens at 1900 when none
 * is known): its reason is shown if it refuses.
 */
export default function EditionMetadataPanel({
  editionId,
  onSaved,
  onClose,
}: Props) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })
  const [fields, setFields] = useState<Fields>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  // The sections that can be collapsed: open when their box is ticked (and then the
  // user may open or close them as they like)
  const [flagsOpen, setFlagsOpen] = useState(false)
  const [translationOpen, setTranslationOpen] = useState(false)
  const closer = useRef(onClose)
  useEffect(() => {
    closer.current = onClose
  }, [onClose])

  useEffect(() => {
    let current = true
    getEditionMetadata(editionId)
      .then((metadata) => {
        if (!current) return
        setFields(fieldsOf(metadata))
        setFlagsOpen(metadata.flagged_content)
        setTranslationOpen(metadata.is_translation)
        setLoaded({ kind: 'done', saved: metadata })
      })
      .catch(
        (reason: unknown) =>
          current &&
          setLoaded({
            kind: 'error',
            message: reason instanceof Error ? reason.message : 'Request failed',
          }),
      )
    return () => {
      current = false
    }
  }, [editionId])

  // "Saved" is shown for a moment, and the panel closes; a change of a field in that
  // moment (which clears `done`) keeps it open.
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => closer.current(), SAVED_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [done])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  function change<K extends keyof Fields>(name: K, value: Fields[K]) {
    setFields((now) => ({ ...now, [name]: value }))
    setDone(false)
  }

  const now = settled(fields)
  const saved = loaded.kind === 'done' ? fieldsOf(loaded.saved) : null
  const same = (name: keyof Fields) =>
    typeof now[name] === 'string'
      ? (now[name] as string).trim() === saved?.[name]
      : now[name] === saved?.[name]
  const changedNames =
    saved === null ? [] : (Object.keys(now) as (keyof Fields)[]).filter((n) => !same(n))
  const changed = changedNames.length > 0
  const missing = missingOf(now)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!changed || busy || missing.length > 0) return
    setBusy(true)
    setError(null)
    try {
      // only what was changed: the others are left as they are
      const sent: Record<string, string | number | boolean | null> = {}
      for (const name of changedNames) {
        const value = now[name]
        if (typeof value === 'boolean') sent[name] = value
        else if (name === 'year') sent.year = value.trim() === '' ? null : Number(value)
        else sent[name] = value.trim() || null
      }
      const metadata = await updateEditionMetadata(
        editionId,
        sent as EditionMetadataChanges,
      )
      setFields(fieldsOf(metadata))
      setLoaded({ kind: 'done', saved: metadata })
      setDone(true)
      onSaved?.(metadata)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Request failed')
    } finally {
      setBusy(false)
    }
  }

  const others = loaded.kind === 'done' ? loaded.saved.work_editions - 1 : 0

  return (
    <div className="review-backdrop">
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Edition metadata"
        className="review-box review-styled metadata-box"
        onSubmit={save}
      >
        <header className="review-header">
          <h2>Edition metadata</h2>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="review-body">
          {loaded.kind === 'loading' && <Loading>Loading the metadata …</Loading>}
          {loaded.kind === 'error' && <p role="alert">{loaded.message}</p>}
          {loaded.kind === 'done' && (
            <>
              <p className="structure-hint">
                The metadata fetched from Polona is not always complete. An empty field
                is cleared.
              </p>
              <fieldset className="metadata-group">
                <legend>Work</legend>
                <p className="structure-hint">
                  The author as “Last name, First names (years)”.{' '}
                  {others > 0
                    ? `The work has ${others} other ${others === 1 ? 'edition' : 'editions'}, which are changed too.`
                    : 'No other edition has this work.'}
                </p>
                <label className="metadata-field">
                  Author
                  <input
                    className="styled-input"
                    value={fields.author}
                    maxLength={300}
                    disabled={busy}
                    onChange={(event) => change('author', event.target.value)}
                  />
                </label>
                <label className="metadata-field">
                  Title
                  <input
                    className="styled-input"
                    value={fields.title}
                    maxLength={1000}
                    disabled={busy}
                    onChange={(event) => change('title', event.target.value)}
                  />
                </label>
              </fieldset>
              <fieldset className="metadata-group">
                <legend>This edition</legend>
                <label className="metadata-field">
                  Place
                  <input
                    className="styled-input"
                    value={fields.place}
                    maxLength={300}
                    disabled={busy}
                    list="metadata-places"
                    autoComplete="off"
                    onChange={(event) => change('place', event.target.value)}
                  />
                  <datalist id="metadata-places">
                    {COMMON_PLACES.map((place) => (
                      <option key={place} value={place} />
                    ))}
                  </datalist>
                </label>
                <label className="metadata-field">
                  Year
                  <select
                    className="styled-input"
                    value={fields.year}
                    disabled={busy}
                    // a year that is not known opens the list at the likeliest one
                    onMouseDown={() => {
                      if (fields.year === '') change('year', String(LIKELY_YEAR))
                    }}
                    onChange={(event) => change('year', event.target.value)}
                  >
                    <option value="">—</option>
                    {YEARS.map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>
              <fieldset className="metadata-group">
                <legend>Content</legend>
                <label className="metadata-check">
                  <input
                    type="checkbox"
                    checked={fields.contains_text}
                    disabled={busy}
                    onChange={(event) => change('contains_text', event.target.checked)}
                  />
                  Contains text
                </label>
                <label className="metadata-field">
                  Type of work (required)
                  <select
                    className="styled-input"
                    value={fields.work_type}
                    required
                    disabled={busy}
                    onChange={(event) => change('work_type', event.target.value)}
                  >
                    {LITERATURE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {labelOf(type)}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>
              <Section
                name="Content flags"
                open={flagsOpen}
                onToggle={() => setFlagsOpen(!flagsOpen)}
                checkbox={
                  <label className="metadata-check">
                    <input
                      type="checkbox"
                      checked={fields.flagged_content}
                      disabled={busy}
                      onChange={(event) => {
                        change('flagged_content', event.target.checked)
                        setFlagsOpen(event.target.checked)
                      }}
                    />
                    Flagged content
                  </label>
                }
              >
                <label className="metadata-field">
                  Reason{fields.flagged_content ? ' (required)' : ''}
                  <select
                    className="styled-input"
                    value={now.flagged_reason}
                    required={fields.flagged_content}
                    disabled={busy || !fields.flagged_content}
                    onChange={(event) => change('flagged_reason', event.target.value)}
                  >
                    <option value="">—</option>
                    {FLAGGED_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {labelOf(reason)}
                      </option>
                    ))}
                  </select>
                </label>
              </Section>
              <Section
                name="Translation"
                open={translationOpen}
                onToggle={() => setTranslationOpen(!translationOpen)}
                checkbox={
                  <label className="metadata-check">
                    <input
                      type="checkbox"
                      checked={fields.is_translation}
                      disabled={busy}
                      onChange={(event) => {
                        change('is_translation', event.target.checked)
                        setTranslationOpen(event.target.checked)
                      }}
                    />
                    Is a translation
                  </label>
                }
              >
                  <label className="metadata-field">
                    Original language{fields.is_translation ? ' (required)' : ''}
                    <select
                      className="styled-input"
                      value={now.original_language}
                      required={fields.is_translation}
                      disabled={busy || !fields.is_translation}
                      onChange={(event) => change('original_language', event.target.value)}
                    >
                      <option value="">—</option>
                      <optgroup label="Languages">
                        {LIVING_LANGUAGES.map(({ code, name }) => (
                          <option key={code} value={code}>
                            {name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Dead and historical languages">
                        {HISTORICAL_LANGUAGES.map(({ code, name }) => (
                          <option key={code} value={code}>
                            {name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </label>
                  <label className="metadata-field">
                    Original title{fields.is_translation ? ' (required)' : ''}
                    <input
                      className="styled-input"
                      value={now.original_title}
                      maxLength={1000}
                      required={fields.is_translation}
                      disabled={busy || !fields.is_translation}
                      onChange={(event) => change('original_title', event.target.value)}
                    />
                  </label>
                  <label className="metadata-field">
                    Translator{fields.is_translation ? ' (required)' : ''}
                    <input
                      className="styled-input"
                      value={now.translator}
                      maxLength={300}
                      required={fields.is_translation}
                      disabled={busy || !fields.is_translation}
                      onChange={(event) => change('translator', event.target.value)}
                    />
                  </label>
              </Section>
              {missing.length > 0 && (
                <p className="structure-hint" role="status">
                  Required: {missing.join(', ')}.
                </p>
              )}
              {error && (
                <p role="alert" className="review-error">
                  {error}
                </p>
              )}
              {done && <p role="status">✓ Saved</p>}
              <div className="metadata-actions">
                <button
                  type="submit"
                  disabled={!changed || busy || missing.length > 0}
                >
                  Save
                </button>
              </div>
            </>
          )}
        </div>
      </form>
    </div>
  )
}
