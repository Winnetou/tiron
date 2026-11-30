import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import {
  ENTITY_LABELS,
  TEXT_LABELS,
  entityKey,
  labelOptions,
  type Decision,
  type Entity,
} from './entities'
import CogIcon from './CogIcon'
import { useFitFontSize } from './fitFont'
import { caretAt, caretInText, selectionInText } from './selection'
import { buildSegments, type Segment, type Stretch, type Word } from './segments'
import type { TextSelection } from './sections'

const NOT_NER = 'Not NER'

/** Is the token a word (letters and digits), not a run of signs? */
const isWord = (word: Word) =>
  /^[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*$/u.test(word.text)

/** The line without the spaces at its ends (the offsets follow). */
function trimmed(line: TextSelection): TextSelection {
  const lead = line.text.length - line.text.trimStart().length
  const text = line.text.trim()
  const start = line.start + [...line.text.slice(0, lead)].length
  return { start, end: start + [...text].length, text }
}

/** About how wide the dialog of a new entity is, to keep it inside the box. */
const POPUP_WIDTH = 300

/** The dialog to add a token: where it is, in the box, and for which text. */
interface TokenPending {
  /** The place in the text, between two characters, in code points. */
  position: number
  forText: string
  left: number
  placement: { top: number } | { bottom: number }
  /** The token is a line of its own, above the line that starts at `position`. */
  newLine?: boolean
}

/** The dialog of a selection: where it is, in the box, and for which text. */
interface Pending {
  selection: TextSelection
  /** The text the selection was made in: it is only valid for that text. */
  forText: string
  left: number
  /** Below the selection, or above it for one in the lower half of the box. */
  placement: { top: number } | { bottom: number }
}

/**
 * The dialog that asks to remove a line: where it is, in the box, and for which
 * text. It is for the line that the selection is in.
 */
interface RemovalPending {
  /** The whole line, trimmed; null if the selection is in more than one line. */
  line: TextSelection | null
  forText: string
  left: number
  placement: { top: number } | { bottom: number }
}

interface EntityMarkProps {
  entity: Entity
  decision: Decision | undefined
  busy: boolean
  /** True while a word inside the entity is being edited. */
  editing: boolean
  children: ReactNode
  onConfirm: (entity: Entity, label: string) => void
  onReject: (entity: Entity) => void
}

/**
 * A recognized entity, in red. While the mouse is over it (or it has the
 * keyboard focus) a small dialog offers all the labels, with the recognized one
 * selected, in case the recognition is wrong, and "Not NER", to be chosen and
 * confirmed. An entity that was confirmed is shown in green and has no dialog.
 */
function EntityMark({
  entity,
  decision,
  busy,
  editing,
  children,
  onConfirm,
  onReject,
}: EntityMarkProps) {
  const [open, setOpen] = useState(false)
  // In the lower half of the page the dialog goes above the entity: below it
  // it would be out of sight.
  const [above, setAbove] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  const [choice, setChoice] = useState(entity.label)
  const confirmed = decision?.kind === 'confirmed'
  const group = `entity-${entity.start}-${entity.end}`

  function confirm() {
    setOpen(false)
    if (choice === NOT_NER) onReject(entity)
    else onConfirm(entity, choice)
  }

  /** Show the dialog (unless there is nothing to choose), placed by where the entity is. */
  function show() {
    const show = !confirmed && !editing
    if (show && wrap.current) {
      const page = wrap.current.closest('.page-box')?.getBoundingClientRect()
      const mark = wrap.current.getBoundingClientRect()
      // (jsdom, the tests, has no layout: everything is at 0, so below)
      setAbove(!!page && mark.bottom - page.top > page.height / 2)
    }
    setOpen(show)
  }

  return (
    <span
      className="entity-wrap"
      ref={wrap}
      onMouseEnter={show}
      onMouseLeave={() => setOpen(false)}
      onFocus={show}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false)
      }}
    >
      <mark
        className={confirmed ? 'entity confirmed' : 'entity'}
        title={confirmed ? `${decision.label}, marked in the XML` : undefined}
        tabIndex={confirmed ? undefined : 0}
        // clicking a word in it starts editing the word: no dialog over it
        onClick={(event) => {
          if ((event.target as Element).closest('.word')) setOpen(false)
        }}
      >
        {children}
      </mark>
      {open && !editing && (
        <div
          role="dialog"
          aria-label={`Named entity: ${entity.text}`}
          className={
            above
              ? 'entity-dialog review-styled above'
              : 'entity-dialog review-styled'
          }
        >
          {[...labelOptions(entity), NOT_NER].map((option) => (
            <label key={option}>
              <input
                type="radio"
                name={group}
                value={option}
                checked={choice === option}
                onChange={() => setChoice(option)}
              />
              {option}
            </label>
          ))}
          <button type="button" onClick={confirm} disabled={busy}>
            Confirm
          </button>
        </div>
      )}
    </span>
  )
}

/** What is between two words on different lines: a line break, or an empty line. */
type LineGap = 'break' | 'empty'

const lineGapName = (kind: LineGap) =>
  kind === 'empty' ? 'empty line' : 'line break'

interface WordEditorProps {
  word: Word
  busy: boolean
  onSubmit: (after: string) => void
  /** Join the word with the previous / next one (only if there is a place). */
  onJoinPrevious?: () => void
  onJoinNext?: () => void
  /** Start a new line before the word (only if the word has one before it). */
  onSplitLine?: () => void
  /**
   * Remove the line break before / after the word (only if there is one). The
   * kind says what is there: a line break, or an empty line.
   */
  onJoinPreviousLine?: () => void
  onJoinNextLine?: () => void
  previousLineKind?: LineGap
  nextLineKind?: LineGap
  /** The spelling is legal in this edition (only offered for a misspelled word). */
  onLegal: () => void
  /** The word goes on in the next line (only for the last word of a line). */
  onContinued?: () => void
  /**
   * Add a new line above the line of the word (only for the first word of a line);
   * it is given the place of the button, for the dialog to appear next to it.
   */
  onAddLineAbove?: (anchor: DOMRect) => void
  /**
   * The best replacements for the word, closest first (the backend gives none for
   * a word at the start or the end of a line). Asked for a misspelled word only.
   */
  onSuggest?: (word: Word) => Promise<string[]>
  onCancel: () => void
}

/**
 * The word as a text field, to be edited in place. Enter confirms and Escape
 * (or leaving the field) cancels. Nothing is sent if the text is empty or is
 * the same as before. A misspelled word also has a "Legal spelling" button next
 * to the field (always the first), to say that the spelling as it is, is legal in
 * the edition, and the replacements that the backend suggests (if it does), each a
 * button that corrects the word to it, after the fixed buttons.
 * ("Legal", not "correct": the dictionary is a modern one, and what was correct
 * in the 19th century often is not anymore; we have no better word for it.)
 * Next to a word that has another one right before or after it, with only a
 * space between, "Join with previous" / "Join with next" remove that space (the
 * OCR split a word in two). "New line here" starts a new line before the word,
 * if the word has another one right before it on the line, and "Remove line
 * break" joins the line with the one before or after it, if the word is the
 * first or the last of its line ("Remove empty line" if there is an empty line
 * between: the paragraphs become one, with a line break). While a request is
 * running the field is disabled
 * and cannot be left.
 *
 * A misspelled word is the one that is clicked most, and it would have up to five
 * buttons, so it has only the two that are used most ("Legal spelling" and
 * "Continued on next line") and the replacements; the others (the joins, the new
 * line, the line breaks) are behind a small cog wheel at the bottom right of the
 * group, which shows them and hides them. A word that is spelled correctly has all
 * of them at once, as it has fewer.
 */
function WordEditor({
  word,
  busy,
  onSubmit,
  onJoinPrevious,
  onJoinNext,
  onSplitLine,
  onJoinPreviousLine,
  onJoinNextLine,
  previousLineKind = 'break',
  nextLineKind = 'break',
  onLegal,
  onContinued,
  onAddLineAbove,
  onSuggest,
  onCancel,
}: WordEditorProps) {
  const [value, setValue] = useState(word.text)
  // The replacements for a misspelled word. If they cannot be had the user can still
  // type the word, so a failure shows nothing.
  const [suggestions, setSuggestions] = useState<string[]>([])
  useEffect(() => {
    if (word.correct || !onSuggest) return
    let current = true
    onSuggest(word)
      .then((found) => current && setSuggestions(found))
      .catch(() => current && setSuggestions([]))
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word])
  const input = useRef<HTMLInputElement>(null)
  // The buttons float over the text, under the field, and take no room in the
  // line. Near the edge of the box they are put on the other side instead.
  const actions = useRef<HTMLSpanElement>(null)
  const [placement, setPlacement] = useState({ right: false, above: false })
  // The less used buttons of a misspelled word, behind the cog wheel
  const [moreShown, setMoreShown] = useState(false)
  const hasMore = !!(
    onJoinPrevious ||
    onJoinNext ||
    onAddLineAbove ||
    onSplitLine ||
    onJoinPreviousLine ||
    onJoinNextLine
  )
  const behindCog = !word.correct && hasMore
  const moreVisible = !behindCog || moreShown

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  useLayoutEffect(() => {
    const group = actions.current
    const box = group?.closest('.page-box')?.getBoundingClientRect()
    if (!group || !box || !group.parentElement) return
    const field = group.parentElement.getBoundingClientRect()
    const size = group.getBoundingClientRect()
    setPlacement({
      // to the right of the box: line up with the right edge of the field
      right: field.left + size.width > box.right && field.right - size.width >= box.left,
      // below the box: above the field, if there is room
      above: field.bottom + size.height > box.bottom && field.top - size.height >= box.top,
    })
  }, [moreVisible]) // (the group is bigger with the other buttons)

  // "Continued on next line": the second of the two buttons that a misspelled word
  // has on view, and in the middle of the others for a correct one
  const continuedButton = onContinued && (
    <button
      type="button"
      className="join-button"
      title="The word goes on in the next line: correct both parts"
      disabled={busy}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onContinued}
    >
      Continued on next line -
    </button>
  )

  function submit() {
    const after = value.trim()
    if (after === word.text) onCancel()
    // an empty field removes the token: the backend replaces it with nothing
    else onSubmit(after)
  }

  return (
    <span
      className="word-editor"
      // Leaving the field and the button cancels. The field is disabled while a
      // request runs, which can blur it: that must not cancel what is being saved.
      onBlur={(event) => {
        if (!busy && !event.currentTarget.contains(event.relatedTarget)) onCancel()
      }}
    >
      <input
        ref={input}
        className="word-input"
        aria-label={`Correct "${word.text}"`}
        title="Leave it empty to remove it"
        value={value}
        size={Math.max(value.length, 2)}
        disabled={busy}
        spellCheck={false}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            submit()
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            onCancel()
          }
        }}
      />
      <span
        ref={actions}
        className={`word-editor-actions${placement.right ? ' right' : ''}${placement.above ? ' above' : ''}`}
        role="group"
        aria-label={`Actions for "${word.text}"`}
      >
        {!word.correct && (
          <button
            type="button"
            className="legal-button"
            title={`"${word.text}" is a legal spelling in this edition`}
            disabled={busy}
            // keep the focus in the field, so clicking does not blur (cancel) it
            onMouseDown={(event) => event.preventDefault()}
            onClick={onLegal}
          >
            Legal spelling
          </button>
        )}
        {!word.correct && continuedButton}
        {/* appended after the fixed buttons, as the backend answers */}
        {suggestions.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="suggestion-button"
            title={`Correct "${word.text}" to "${suggestion}"`}
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSubmit(suggestion)}
          >
            {suggestion}
          </button>
        ))}
        {moreVisible && (
          <>
          {onJoinPrevious && (
            <button
              type="button"
              className="join-button"
              title="Remove the space before the word"
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onJoinPrevious}
            >
              ← Join with previous
            </button>
          )}
          {onJoinNext && (
            <button
              type="button"
              className="join-button"
              title="Remove the space after the word"
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onJoinNext}
            >
              Join with next →
            </button>
          )}
          {word.correct && continuedButton}
          {onAddLineAbove && (
            <button
              type="button"
              className="join-button"
              title="Add a new line of text above this line"
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                const anchor = event.currentTarget.getBoundingClientRect()
                onAddLineAbove(anchor)
              }}
            >
              ↑ Add line above
            </button>
          )}
          {onSplitLine && (
            <button
              type="button"
              className="join-button"
              title="Start a new line before the word"
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onSplitLine}
            >
              ↵ New line here
            </button>
          )}
          {onJoinPreviousLine && (
            <button
              type="button"
              className="join-button"
              title={
                previousLineKind === 'empty'
                  ? 'Remove the empty line above the word'
                  : 'Remove the line break before the word: the line joins the one above'
              }
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onJoinPreviousLine}
            >
              ↑ Remove {lineGapName(previousLineKind)}
            </button>
          )}
          {onJoinNextLine && (
            <button
              type="button"
              className="join-button"
              title={
                nextLineKind === 'empty'
                  ? 'Remove the empty line below the word'
                  : 'Remove the line break after the word: the line below joins this one'
              }
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onJoinNextLine}
            >
              Remove {lineGapName(nextLineKind)} ↓
            </button>
          )}
          </>
        )}
        {behindCog && (
          <button
            type="button"
            className="more-actions-button"
            aria-label="More actions"
            aria-expanded={moreShown}
            title={
              moreShown
                ? 'Fewer actions'
                : 'More actions: join the words, a new line, remove a line break'
            }
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setMoreShown(!moreShown)}
          >
            <CogIcon size={12} />
          </button>
        )}
      </span>
    </span>
  )
}

interface ContinuedEditorProps {
  first: Word
  second: Word
  busy: boolean
  onSubmit: (firstAfter: string, secondAfter: string) => void
  onCancel: () => void
}

/**
 * The editor of a word that goes on in the next line: two fields with a hyphen
 * between them, the last word of the line and the first word of the next one, and
 * a "Save" button. Nothing is sent before it, so the second part can be corrected
 * together with the first. A hyphen typed at the end of the first part counts once.
 * Enter in a field saves; Escape (or leaving the editor) cancels.
 */
function ContinuedEditor({
  first,
  second,
  busy,
  onSubmit,
  onCancel,
}: ContinuedEditorProps) {
  const [firstValue, setFirstValue] = useState(first.text)
  const [secondValue, setSecondValue] = useState(second.text)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  const firstAfter = firstValue.trim().replace(/-+$/, '')
  const secondAfter = secondValue.trim()
  const valid =
    firstAfter !== '' &&
    secondAfter !== '' &&
    !/\s/.test(firstAfter) &&
    !/\s/.test(secondAfter)

  function submit() {
    if (valid && !busy) onSubmit(firstAfter, secondAfter)
  }
  const keys = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      submit()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      onCancel()
    }
  }

  return (
    <span
      className="word-editor continued-editor"
      role="group"
      aria-label="Word continued on the next line"
      onBlur={(event) => {
        if (!busy && !event.currentTarget.contains(event.relatedTarget)) onCancel()
      }}
    >
      <input
        ref={input}
        className="word-input"
        aria-label="First part"
        value={firstValue}
        size={Math.max(firstValue.length, 2)}
        disabled={busy}
        spellCheck={false}
        onChange={(event) => setFirstValue(event.target.value)}
        onKeyDown={keys}
      />
      <span className="continued-hyphen">-</span>
      <input
        className="word-input"
        aria-label="Second part"
        value={secondValue}
        size={Math.max(secondValue.length, 2)}
        disabled={busy}
        spellCheck={false}
        onChange={(event) => setSecondValue(event.target.value)}
        onKeyDown={keys}
      />
      <button
        type="button"
        className="join-button"
        disabled={busy || !valid}
        onClick={submit}
      >
        Save
      </button>
    </span>
  )
}

interface Props {
  text: string
  /** Every word of the text, with its verdict; null if not known. */
  words: Word[] | null
  /** Null until the entities have been recognized. */
  entities: Entity[] | null
  /** What was decided about the entities so far, by entityKey. */
  decisions: Record<string, Decision>
  /** True while a request is running: nothing can be confirmed meanwhile. */
  busy: boolean
  onConfirm: (entity: Entity, label: string) => void
  onReject: (entity: Entity) => void
  /** The user corrected a word: it becomes `after`. */
  onCorrectWord: (word: Word, after: string) => void
  /** The user says the spelling of a misspelled word is legal in the edition. */
  onLegalSpelling: (word: Word) => void
  /**
   * The user corrected a word that goes on in the next line (the last word of a
   * line and the first of the next one): what they become, without the hyphen.
   * Without it (outside the correction view) there is no such button.
   */
  onContinueWord?: (
    first: Word,
    second: Word,
    firstAfter: string,
    secondAfter: string,
  ) => void
  /**
   * The best replacements for a misspelled word, closest first: shown as buttons
   * when the word is edited. Without it there are none.
   */
  onSuggestSpelling?: (word: Word) => Promise<string[]>
  /**
   * The user selected some text and chose a label for it: an entity that the
   * recognition did not find. Without it (outside the NER view) a selection
   * does nothing.
   */
  onCreateEntity?: (selection: TextSelection, label: string) => void
  /**
   * The user double-clicked a place of the text and typed a token that the OCR
   * missed: it goes there (`position` is between two characters, in code
   * points). Without it (outside the correction view) a double click does
   * nothing.
   */
  onAddToken?: (position: number, token: string, newLine?: boolean) => void
  /**
   * The user selected some text in one line and confirmed that the whole line is
   * to be removed (OCR rubbish). Without it (outside the correction view) a
   * selection does not offer to remove anything.
   */
  onRemoveLine?: (line: TextSelection) => void
  /**
   * The user chose to join a word with its neighbour, two words that the OCR
   * split: the space between them goes. Without it (outside the correction
   * view) the words cannot be joined.
   */
  onJoinWords?: (words: Word[]) => void
  /**
   * The user chose to start a new line before a word: between it and the word
   * before it, two words of one line, the space becomes a line break. Without it
   * (outside the correction view) the line cannot be split.
   */
  onSplitLine?: (words: Word[]) => void
  /**
   * The user chose to remove the line break between a word and the one before
   * or after it, on another line: the two lines become one. Without it (outside
   * the correction view) a line break cannot be removed.
   */
  onJoinLines?: (words: Word[]) => void
  /**
   * The page has no text (the OCR found nothing): there is no place to
   * double-click, so a field and an "Add text" button take the place of the
   * hint. The text is sent as a token at position 0, like any other token.
   */
  emptyPage?: boolean
  /**
   * A stretch of the text to show (code point offsets): the words that overlap
   * it are marked, and the first of them is scrolled into view.
   */
  highlight?: { start: number; end: number } | null
  /**
   * The notes in the margin of the page (code point offsets): they are not part of
   * the body of the page, so they are shown at the side, in a box of their own,
   * where they stand in the text. Nothing in the text itself changes.
   */
  margins?: Stretch[]
}

/**
 * The text of a page. Misspelled words are in red; any word can be clicked to
 * correct it in place, and a misspelled one can also be declared a legal
 * spelling. The recognized entities are marked in red as well (the
 * ones rejected as "Not NER" are not marked any more).
 */
export default function PageText({
  text,
  words,
  entities,
  decisions,
  busy,
  onConfirm,
  onReject,
  onCorrectWord,
  onLegalSpelling,
  onContinueWord,
  onSuggestSpelling,
  onCreateEntity,
  onAddToken,
  onRemoveLine,
  onJoinWords,
  onSplitLine,
  onJoinLines,
  emptyPage,
  highlight,
  margins,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLPreElement>(null)
  // the font size follows the longest line: it fits the box, and the box is full
  useFitFontSize(box, text)
  // The selection that a new entity can be made of, and the label chosen for it.
  const [pending, setPending] = useState<Pending | null>(null)
  const [label, setLabel] = useState('')
  const active = pending && pending.forText === text ? pending : null

  // The place where a token is being added, and what was typed for it.
  const [tokenAt, setTokenAt] = useState<TokenPending | null>(null)
  const [token, setToken] = useState('')
  const addingAt = tokenAt && tokenAt.forText === text ? tokenAt : null
  // The first text of a page that has none
  const [firstText, setFirstText] = useState('')
  function addFirstText() {
    const typed = firstText.trim().replace(/\s+/g, ' ')
    if (!onAddToken || typed === '') return
    onAddToken(0, typed)
    setFirstText('')
  }

  // The dialog that asks to remove the line of a selection
  const [removal, setRemoval] = useState<RemovalPending | null>(null)
  const removing = removal && removal.forText === text ? removal : null

  function clear() {
    setPending(null)
    setLabel('')
    setTokenAt(null)
    setToken('')
    setRemoval(null)
  }

  // Escape closes the dialogs wherever the keyboard focus is.
  const open = active !== null || addingAt !== null || removing !== null
  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        clear()
        window.getSelection()?.removeAllRanges()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  /**
   * A double click on a place of the text (not on a word, which is for editing
   * it): the dialog to add a token there appears next to the click.
   */
  function doubleClicked(event: MouseEvent<HTMLElement>) {
    if (!onAddToken || !wrap.current || !box.current) return
    if ((event.target as Element).closest('.word, [role="dialog"]')) return
    const caret = caretAt(event.clientX, event.clientY)
    const position = caret && caretInText(box.current, caret.node, caret.offset, text)
    // the double click selected the word under it: that is not wanted
    window.getSelection()?.removeAllRanges()
    if (position === null || position === undefined) return clear()

    const area = wrap.current.getBoundingClientRect()
    const lower = event.clientY - area.top > area.height / 2
    setPending(null)
    setTokenAt({
      position,
      forText: text,
      left: Math.max(0, Math.min(event.clientX - area.left, area.width - POPUP_WIDTH)),
      placement: lower
        ? { bottom: Math.max(0, area.bottom - event.clientY + 6) }
        : { top: event.clientY - area.top + 6 },
    })
    setToken('')
  }

  /**
   * The "Add line above" button of the first word of a line (`anchor` is where the
   * button is): the dialog for the new line appears next to it. The new line is
   * above the line that starts at `position`.
   */
  function addLineAbove(position: number, anchor: DOMRect) {
    if (!wrap.current) return
    const area = wrap.current.getBoundingClientRect()
    const lower = anchor.bottom - area.top > area.height / 2
    setPending(null)
    setTokenAt({
      position,
      forText: text,
      left: Math.max(0, Math.min(anchor.left - area.left, area.width - POPUP_WIDTH)),
      placement: lower
        ? { bottom: Math.max(0, area.bottom - anchor.top + 6) }
        : { top: anchor.bottom - area.top + 6 },
      newLine: true,
    })
    setToken('')
  }

  function add() {
    // several words are fine: a run of spaces is one
    const typed = token.trim().replace(/\s+/g, ' ')
    if (!addingAt || !onAddToken || typed === '') return
    onAddToken(addingAt.position, typed, addingAt.newLine)
    clear()
  }

  /** Called when a selection may have been made: show the dialog for it. */
  function read() {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return clear()
    }
    const range = selection.getRangeAt(0)
    const found = box.current && selectionInText(box.current, range, text)
    if (!found || !wrap.current) return clear()

    // jsdom (the tests) has no layout: then the dialog is at the corner
    const rect = range.getBoundingClientRect?.() ?? new DOMRect()
    const area = wrap.current.getBoundingClientRect()
    const lower = rect.bottom - area.top > area.height / 2
    setPending({
      selection: found,
      forText: text,
      left: Math.max(0, Math.min(rect.right - area.left, area.width - POPUP_WIDTH)),
      placement: lower
        ? { bottom: Math.max(0, area.bottom - rect.top + 6) }
        : { top: rect.bottom - area.top + 6 },
    })
    setLabel('')
  }

  /**
   * Called when a selection may have been made in the correction view: the dialog
   * asks whether the whole line it is in is to be removed. A selection that is in
   * more than one line cannot be removed; the dialog says so.
   */
  function readLine(event: MouseEvent<HTMLElement> | ReactKeyboardEvent<HTMLElement>) {
    // typing in the editor of a word is not selecting text of the page
    if ((event.target as Element).closest('input, select, textarea')) return
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return clear()
    }
    const range = selection.getRangeAt(0)
    const found = box.current && selectionInText(box.current, range, text)
    if (!found || !wrap.current) return clear()

    // the whole line, from the line break before it to the one after it
    const points = Array.from(text)
    let lineStart = found.start
    while (lineStart > 0 && points[lineStart - 1] !== '\n') lineStart--
    let lineEnd = found.end
    while (lineEnd < points.length && points[lineEnd] !== '\n') lineEnd++
    const whole = points.slice(lineStart, lineEnd).join('')
    const line = found.text.includes('\n')
      ? null
      : { start: lineStart, end: lineEnd, text: whole }

    // jsdom (the tests) has no layout: then the dialog is at the corner
    const rect = range.getBoundingClientRect?.() ?? new DOMRect()
    const area = wrap.current.getBoundingClientRect()
    const lower = rect.bottom - area.top > area.height / 2
    setPending(null)
    setTokenAt(null)
    setRemoval({
      line: line && line.text.trim() !== '' ? trimmed(line) : null,
      forText: text,
      left: Math.max(0, Math.min(rect.right - area.left, area.width - POPUP_WIDTH)),
      placement: lower
        ? { bottom: Math.max(0, area.bottom - rect.top + 6) }
        : { top: rect.bottom - area.top + 6 },
    })
  }

  function removeSelectedLine() {
    if (!removing?.line || !onRemoveLine) return
    onRemoveLine(removing.line)
    clear()
    window.getSelection()?.removeAllRanges()
  }

  function create() {
    if (!active || !onCreateEntity || label === '') return
    onCreateEntity(active.selection, label)
    clear()
    window.getSelection()?.removeAllRanges()
  }
  // The word being edited. It is only valid for the words it was chosen from: a
  // new text has new words, and then nothing is being edited.
  const [editing, setEditing] = useState<{
    word: Word
    among: Word[] | null
  } | null>(null)
  const editedWord = editing && editing.among === words ? editing.word : null
  // The editor of a word that goes on in the next line, instead of the one word's
  const [continued, setContinued] = useState<Word | null>(null)
  const continuing = continued !== null && continued === editedWord

  const shown = (entities ?? []).filter(
    (entity) => decisions[entityKey(entity)]?.kind !== 'rejected',
  )
  const segments = buildSegments(text, words ?? [], shown, margins ?? [])

  // The editor takes the place of the first segment of the word; the others
  // (a word that an entity cuts in two) are left out meanwhile.
  // Words that are only a space apart can be joined (not across a line break
  // or punctuation).
  const codePoints = Array.from(text)
  const apart = (before: Word, after: Word) =>
    codePoints.slice(before.end, after.start).join('') === ' '
  // Words on two lines, with only a line break between them, or an empty line
  // (a paragraph break): what is between them, or null
  const lineGap = (before: Word, after: Word): LineGap | null => {
    const between = codePoints.slice(before.end, after.start).join('')
    return between === '\n' ? 'break' : between === '\n\n' ? 'empty' : null
  }
  const sorted = [...(words ?? [])].sort((a, b) => a.start - b.start)
  const editorAt = segments.findIndex((segment) => segment.word === editedWord)
  function render(segment: Segment, index: number): ReactNode {
    const { word } = segment
    const key = `s${index}`
    if (!word) return segment.text
    if (word === editedWord) {
      if (index !== editorAt) return null
      const at = sorted.indexOf(word)
      const previous = sorted[at - 1]
      const next = sorted[at + 1]
      const joinWith = (pair: Word[]) => () => {
        setEditing(null)
        onJoinWords?.(pair)
      }
      const splitAt = (pair: Word[]) => () => {
        setEditing(null)
        onSplitLine?.(pair)
      }
      const joinLinesOf = (pair: Word[]) => () => {
        setEditing(null)
        onJoinLines?.(pair)
      }
      if (continuing && next && onContinueWord) {
        return (
          <ContinuedEditor
            key={key}
            first={word}
            second={next}
            busy={busy}
            onSubmit={(firstAfter, secondAfter) =>
              onContinueWord(word, next, firstAfter, secondAfter)
            }
            onCancel={() => setEditing(null)}
          />
        )
      }
      return (
        <WordEditor
          key={key}
          word={word}
          busy={busy}
          onSubmit={(after) => onCorrectWord(word, after)}
          onJoinPrevious={
            onJoinWords && previous && apart(previous, word)
              ? joinWith([previous, word])
              : undefined
          }
          onJoinNext={
            onJoinWords && next && apart(word, next)
              ? joinWith([word, next])
              : undefined
          }
          onSplitLine={
            onSplitLine && previous && apart(previous, word)
              ? splitAt([previous, word])
              : undefined
          }
          onJoinPreviousLine={
            onJoinLines && previous && lineGap(previous, word)
              ? joinLinesOf([previous, word])
              : undefined
          }
          previousLineKind={previous ? (lineGap(previous, word) ?? undefined) : undefined}
          onJoinNextLine={
            onJoinLines && next && lineGap(word, next)
              ? joinLinesOf([word, next])
              : undefined
          }
          nextLineKind={next ? (lineGap(word, next) ?? undefined) : undefined}
          onLegal={() => onLegalSpelling(word)}
          onContinued={
            onContinueWord &&
            next &&
            lineGap(word, next) === 'break' &&
            isWord(word) &&
            isWord(next)
              ? () => setContinued(word)
              : undefined
          }
          onAddLineAbove={
            onAddToken && (!previous || lineGap(previous, word))
              ? (anchor) => {
                  setEditing(null)
                  addLineAbove(word.start, anchor)
                }
              : undefined
          }
          onSuggest={onSuggestSpelling}
          onCancel={() => setEditing(null)}
        />
      )
    }
    const edit = () => {
      // dragging over a word selects it (to remove its line): that is no click
      if (onRemoveLine && !window.getSelection()?.isCollapsed) return
      setEditing({ word, among: words })
    }
    return (
      <span
        key={key}
        className={`${word.correct ? 'word' : 'word misspelled'}${
          highlight && word.start < highlight.end && word.end > highlight.start
            ? ' pointed'
            : ''
        }`}
        // misspelled words can be reached with the keyboard too
        tabIndex={word.correct ? undefined : 0}
        onClick={edit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') edit()
        }}
      >
        {segment.text}
      </span>
    )
  }

  const items: ReactNode[] = []
  for (let i = 0; i < segments.length; ) {
    const { entity } = segments[i]
    if (!entity && segments[i].margin) {
      // a note in the margin: its stretches go in one box, which is set at the side
      const first = i
      const note: ReactNode[] = []
      while (i < segments.length && segments[i].margin && !segments[i].entity) {
        note.push(render(segments[i], i))
        i++
      }
      items.push(
        <span key={`m${first}`} className="margin-note" data-label="Margin note">
          {note}
        </span>,
      )
      continue
    }
    if (!entity) {
      items.push(render(segments[i], i))
      i++
      continue
    }
    const group: Segment[] = []
    const first = i
    while (i < segments.length && segments[i].entity === entity) {
      group.push(segments[i])
      i++
    }
    items.push(
      <EntityMark
        key={`e${first}`}
        entity={entity}
        decision={decisions[entityKey(entity)]}
        busy={busy}
        editing={editedWord !== null && group.some((s) => s.word === editedWord)}
        onConfirm={onConfirm}
        onReject={onReject}
      >
        {group.map((segment, index) => render(segment, first + index))}
      </EntityMark>,
    )
  }

  // The place that is pointed at is brought into view, if it is out of it.
  const highlighted = highlight ? `${highlight.start}-${highlight.end}` : null
  useEffect(() => {
    if (highlighted === null) return
    box.current
      ?.querySelector<HTMLElement>('.pointed')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [highlighted])

  const pre = (
    <pre
      ref={box}
      className="page-box"
      role="region"
      aria-label="Page text"
      tabIndex={0}
      onMouseUp={onCreateEntity ? read : onRemoveLine ? readLine : undefined}
      onKeyUp={onCreateEntity ? read : onRemoveLine ? readLine : undefined}
      onDoubleClick={onAddToken ? doubleClicked : undefined}
    >
      {items}
    </pre>
  )
  if (!onCreateEntity && !onAddToken && !onRemoveLine) return pre

  return (
    <div className="structure-wrap" ref={wrap}>
      {emptyPage && onAddToken ? (
        <form
          className="empty-page review-styled"
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy) addFirstText()
          }}
        >
          <p className="structure-hint">
            This page has no text. Add the text that the OCR missed:
          </p>
          <input
            aria-label="Text to add to the empty page"
            className="styled-input"
            placeholder="Text"
            size={30}
            maxLength={200}
            spellCheck={false}
            value={firstText}
            disabled={busy}
            onChange={(event) => setFirstText(event.target.value)}
          />
          <button type="submit" disabled={firstText.trim() === '' || busy}>
            Add text
          </button>
        </form>
      ) : (
        <p className="structure-hint">
          {onCreateEntity
            ? 'Select some text to mark it as a named entity the recognition missed.'
            : 'Double-click a place in the text to add text that the OCR missed.' +
              (onRemoveLine ? ' Select some text in a line to remove the line.' : '')}
        </p>
      )}
      {pre}
      {addingAt && (
        <div
          role="dialog"
          aria-label={addingAt.newLine ? 'Add a line above' : 'Add a text token'}
          className={`structure-popup review-styled ${'bottom' in addingAt.placement ? 'above' : 'below'}`}
          style={{ left: addingAt.left, ...addingAt.placement }}
        >
          <input
            aria-label={addingAt.newLine ? 'Text of the new line' : 'Text to add'}
            className="styled-input"
            placeholder={addingAt.newLine ? 'Text of the new line' : 'Text'}
            size={20}
            maxLength={200}
            autoFocus
            spellCheck={false}
            value={token}
            onChange={(event) => setToken(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !busy) add()
            }}
          />
          <button
            type="button"
            onClick={add}
            disabled={token.trim() === '' || busy}
          >
            Add
          </button>
        </div>
      )}
      {removing && (
        <div
          role="dialog"
          aria-label="Remove the line"
          className={`structure-popup review-styled ${'bottom' in removing.placement ? 'above' : 'below'}`}
          style={{ left: removing.left, ...removing.placement }}
        >
          {removing.line ? (
            <>
              <span className="removal-question">Remove this whole line?</span>
              <q className="removal-line">{removing.line.text}</q>
              <button type="button" onClick={removeSelectedLine} disabled={busy}>
                Remove line
              </button>
              <button type="button" onClick={clear}>
                Cancel
              </button>
            </>
          ) : (
            <span className="removal-question">
              Select text in one line only: a line is removed at a time.
            </span>
          )}
        </div>
      )}
      {active && (
        <div
          role="dialog"
          aria-label="Mark the selected text as a named entity"
          className={`structure-popup review-styled ${'bottom' in active.placement ? 'above' : 'below'}`}
          style={{ left: active.left, ...active.placement }}
        >
          <select
            aria-label="Named entity"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          >
            <option value="">Choose a label…</option>
            {ENTITY_LABELS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
            {TEXT_LABELS.map(({ label: option, description }) => (
              <option key={option} value={option}>
                {option} ({description})
              </option>
            ))}
          </select>
          <button type="button" onClick={create} disabled={label === '' || busy}>
            Confirm
          </button>
        </div>
      )}
    </div>
  )
}
