import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Globe2, Search } from 'lucide-react'
import { cn } from '../lib/cn'
import {
  PHONE_COUNTRIES,
  formatNationalNumber,
  getPhoneCountry,
  maskForCountry,
  maxNationalDigits,
  pickCountryForDial,
  validatePhoneNumber,
  type PhoneCountry,
  type PhoneValidation,
} from '../lib/phone'

interface PhoneFieldProps {
  /** ISO-2 country selected initially. Defaults to Egypt. */
  initialCountry?: string
  onChange: (result: PhoneValidation) => void
  className?: string
}

const PANEL_WIDTH = 320
const PANEL_GAP = 12
const VIEWPORT_MARGIN = 12
const PANEL_MAX_HEIGHT = 320
const PANEL_ESTIMATED_HEIGHT = 300
const MIN_LEFT_WIDTH = 220

interface PanelPosition {
  left: number
  top: number
  width: number
  maxHeight: number
}

function flagEmoji(iso2: string): string {
  return iso2
    .toUpperCase()
    .replace(/./g, (char) => String.fromCodePoint(127397 + char.charCodeAt(0)))
}

function Flag({ iso2, className }: { iso2: string | null; className?: string }) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [iso2])

  if (!iso2) {
    return <Globe2 size={18} className={cn('shrink-0 text-muted', className)} />
  }
  if (failed) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex h-4 w-6 shrink-0 items-center justify-center text-[13px] leading-none',
          className,
        )}
      >
        {flagEmoji(iso2)}
      </span>
    )
  }
  return (
    <img
      src={`https://flagcdn.com/w40/${iso2.toLowerCase()}.png`}
      alt=""
      width={24}
      height={16}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn('h-4 w-6 shrink-0 rounded-[2px] object-cover', className)}
    />
  )
}

export default function PhoneField({
  initialCountry = 'EG',
  onChange,
  className,
}: PhoneFieldProps) {
  const initial =
    getPhoneCountry(initialCountry) ?? getPhoneCountry('EG') ?? PHONE_COUNTRIES[0]
  const [selectedIso, setSelectedIso] = useState<string | null>(initial.iso2)
  const [dialCode, setDialCode] = useState(initial.dial)
  const [nationalDigits, setNationalDigits] = useState('')
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [touched, setTouched] = useState(false)

  const [panelPosition, setPanelPosition] = useState<PanelPosition | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const selectedCountry = selectedIso ? getPhoneCountry(selectedIso) : null
  const mask = maskForCountry(selectedCountry)
  const displayValue = formatNationalNumber(nationalDigits, mask)
  const validation = useMemo(
    () => validatePhoneNumber(dialCode, nationalDigits, selectedCountry),
    [dialCode, nationalDigits, selectedCountry],
  )

  useEffect(() => {
    onChangeRef.current(validation)
  }, [validation])

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!containerRef.current?.contains(target) && !panelRef.current?.contains(target)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  // The menu is portalled to <body> and floats to the left of the field so the
  // auth card's scroll container can never clip or overlap it.
  useLayoutEffect(() => {
    if (!open) {
      setPanelPosition(null)
      return
    }
    const updatePosition = () => {
      const anchor = containerRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const maxHeight = Math.min(PANEL_MAX_HEIGHT, viewportHeight - VIEWPORT_MARGIN * 2)
      const panelHeight = Math.min(maxHeight, PANEL_ESTIMATED_HEIGHT)
      const leftSpace = rect.left - PANEL_GAP - VIEWPORT_MARGIN

      let left: number
      let width: number
      let top: number
      if (leftSpace >= MIN_LEFT_WIDTH) {
        width = Math.min(PANEL_WIDTH, leftSpace)
        left = rect.left - PANEL_GAP - width
        top = Math.max(
          VIEWPORT_MARGIN,
          Math.min(rect.top, viewportHeight - VIEWPORT_MARGIN - panelHeight),
        )
      } else {
        width = Math.min(PANEL_WIDTH, viewportWidth - VIEWPORT_MARGIN * 2)
        left = Math.max(
          VIEWPORT_MARGIN,
          Math.min(rect.left, viewportWidth - VIEWPORT_MARGIN - width),
        )
        const spaceBelow = viewportHeight - rect.bottom - PANEL_GAP - VIEWPORT_MARGIN
        const spaceAbove = rect.top - PANEL_GAP - VIEWPORT_MARGIN
        top =
          spaceBelow >= panelHeight || spaceBelow >= spaceAbove
            ? Math.min(
                rect.bottom + PANEL_GAP,
                Math.max(VIEWPORT_MARGIN, viewportHeight - VIEWPORT_MARGIN - panelHeight),
              )
            : Math.max(VIEWPORT_MARGIN, rect.top - PANEL_GAP - panelHeight)
      }

      setPanelPosition((previous) => {
        if (
          previous &&
          previous.left === left &&
          previous.top === top &&
          previous.width === width &&
          previous.maxHeight === maxHeight
        ) {
          return previous
        }
        return { left, top, width, maxHeight }
      })
    }

    updatePosition()
    const handleScroll = (event: Event) => {
      if (panelRef.current?.contains(event.target as Node)) return
      updatePosition()
    }
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [open])

  useEffect(() => {
    if (open) searchRef.current?.focus()
  }, [open])

  const normalizedQuery = query.trim().toLowerCase()
  const filteredCountries = useMemo(() => {
    if (!normalizedQuery) return PHONE_COUNTRIES
    const queryDial = normalizedQuery.replace(/^\+/, '')
    const digitsOnly = /^\d+$/.test(queryDial)
    return PHONE_COUNTRIES.filter((country) => {
      if (digitsOnly) return country.dial === queryDial
      return (
        country.name.toLowerCase().includes(normalizedQuery) ||
        country.iso2.toLowerCase() === normalizedQuery
      )
    })
  }, [normalizedQuery])

  const handleDialChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 3)
    setDialCode(digits)
    const nextCountry = pickCountryForDial(digits, selectedIso)
    setSelectedIso(nextCountry?.iso2 ?? null)
    setNationalDigits((previous) => previous.slice(0, maxNationalDigits(nextCountry)))
  }

  const handleNationalChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, maxNationalDigits(selectedCountry))
    setNationalDigits(digits)
    setTouched(true)
  }

  const selectCountry = (country: PhoneCountry) => {
    setSelectedIso(country.iso2)
    setDialCode(country.dial)
    setNationalDigits((previous) => previous.slice(0, country.max))
    setOpen(false)
    setQuery('')
  }

  const showError = touched && !validation.complete && !!validation.error
  const digitRange = selectedCountry
    ? selectedCountry.min === selectedCountry.max
      ? `${selectedCountry.max}`
      : `${selectedCountry.min}–${selectedCountry.max}`
    : null

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <div
        className={cn(
          'flex items-stretch rounded-2xl border bg-surface-2 transition-colors focus-within:border-accent focus-within:ring-1 focus-within:ring-accent/40',
          showError ? 'border-red-500/50' : 'border-border',
        )}
      >
        <button
          type="button"
          onClick={() => {
            setOpen((value) => !value)
            setQuery('')
          }}
          className="flex shrink-0 items-center gap-1.5 rounded-l-2xl pl-3 pr-2 text-muted hover:bg-surface/60 hover:text-text transition-colors cursor-pointer"
          aria-label={
            selectedCountry
              ? `Choose country code, currently ${selectedCountry.name}`
              : 'Choose country code'
          }
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          <Flag iso2={selectedCountry?.iso2 ?? null} />
          <ChevronDown
            size={14}
            className={cn('transition-transform duration-200', open && 'rotate-180')}
          />
        </button>

        <div className="flex items-center border-l border-border/70 pl-2">
          <span className="text-[14px] text-muted">+</span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="tel-country-code"
            aria-label="Country calling code"
            value={dialCode}
            onChange={(event) => handleDialChange(event.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="20"
            maxLength={3}
            className="w-[2.15rem] bg-transparent py-3 text-left text-[14px] font-medium text-text placeholder:text-muted/50 outline-none"
          />
        </div>

        <span className="my-3 w-px shrink-0 bg-border/70" aria-hidden="true" />

        <input
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          aria-label="Phone number (optional)"
          value={displayValue}
          onChange={(event) => handleNationalChange(event.target.value)}
          onBlur={() => setTouched(true)}
          placeholder={mask}
          className="min-w-0 flex-1 bg-transparent px-3 py-3 text-[14px] text-text placeholder:text-muted/40 outline-none"
        />
      </div>

      {showError ? (
        <p className="mt-1.5 px-1 text-[11px] text-red-400">{validation.error}</p>
      ) : (
        <p className="mt-1.5 px-1 text-[11px] text-muted/70">
          {selectedCountry
            ? `Optional · ${selectedCountry.name} · ${digitRange} digits · Used for WhatsApp contact.`
            : 'Optional. Pick a country from the list or type a valid calling code.'}
        </p>
      )}

      {open &&
        panelPosition &&
        createPortal(
          <div
            ref={panelRef}
            style={{
              left: panelPosition.left,
              top: panelPosition.top,
              width: panelPosition.width,
              maxHeight: panelPosition.maxHeight,
            }}
            className="fixed z-[100] flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl animate-popover-in"
          >
            <div className="shrink-0 border-b border-border p-2">
              <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3">
                <Search size={14} className="shrink-0 text-muted" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      if (filteredCountries[0]) selectCountry(filteredCountries[0])
                    }
                  }}
                  placeholder="Search country or code"
                  aria-label="Search countries"
                  className="w-full bg-transparent py-2 text-[12.5px] text-text placeholder:text-muted/60 outline-none"
                />
              </div>
            </div>
            <div role="listbox" className="min-h-0 max-h-56 flex-1 overflow-y-auto p-1">
              {filteredCountries.map((country) => {
                const selected = country.iso2 === selectedIso
                return (
                  <button
                    key={country.iso2}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => selectCountry(country)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors cursor-pointer',
                      selected
                        ? 'bg-accent/10 text-text'
                        : 'text-muted hover:bg-surface-2 hover:text-text',
                    )}
                  >
                    <Flag iso2={country.iso2} />
                    <span className="min-w-0 flex-1 truncate">{country.name}</span>
                    <span className="font-mono text-[11.5px] text-muted">+{country.dial}</span>
                    {selected && <Check size={13} className="shrink-0 text-accent" />}
                  </button>
                )
              })}
              {filteredCountries.length === 0 && (
                <p className="px-3 py-5 text-center text-[12px] text-muted">No countries found.</p>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
