import React, { useId, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export const CRAFT_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
  mass: 0.85,
}

export interface InlineAccordionOption<T extends string> {
  value: T
  label: string
  description?: string
}

/**
 * @dev_ya-inspired inline accordion row:
 * - Warm-beige hover pill on the row header
 * - Smooth in-card expansion pushing siblings downward
 * - Shared-element pale-blue active selection pill + blue check
 */
export function InlineAccordionRow<T extends string>({
  icon: Icon,
  label,
  valueLabel,
  value,
  options,
  onChange,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  disabled = false,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  valueLabel?: string
  value: T
  options: InlineAccordionOption<T>[]
  onChange: (next: T) => void
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  disabled?: boolean
  className?: string
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const isOpen = controlledOpen ?? internalOpen
  const toggle = () => {
    if (disabled) return
    const next = !isOpen
    if (controlledOpen === undefined) setInternalOpen(next)
    onOpenChange?.(next)
  }
  const activeOption = options.find(opt => opt.value === value)
  const pillGroupId = useId()

  return (
    <motion.div layout="position" transition={CRAFT_SPRING} className={cn('px-2 py-1.5', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-expanded={isOpen}
        onClick={toggle}
        className={cn(
          'flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors',
          'hover:bg-[hsl(var(--surface-hover))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isOpen && 'bg-[hsl(var(--surface-hover))]',
          disabled && 'cursor-not-allowed opacity-55',
        )}
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary/90 text-foreground/80">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-sm font-medium text-foreground">{label}</span>
        <motion.span
          key={valueLabel || activeOption?.label || value}
          initial={{ opacity: 0, x: 5 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="text-xs text-muted-foreground"
        >
          {valueLabel ?? activeOption?.label ?? value}
        </motion.span>
        <motion.span
          animate={{ rotate: isOpen ? 90 : 0 }}
          transition={CRAFT_SPRING}
          className="text-muted-foreground/80"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="options"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div role="radiogroup" aria-label={label} className="mt-1 flex flex-col gap-0.5 pl-10 pr-2 pb-1">
              {options.map(option => {
                const selected = option.value === value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      onChange(option.value)
                      if (controlledOpen === undefined) setInternalOpen(false)
                      onOpenChange?.(false)
                    }}
                    className={cn(
                      'relative flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors',
                      selected
                        ? 'font-medium text-foreground'
                        : 'text-foreground/80 hover:bg-[hsl(var(--surface-hover))]',
                    )}
                  >
                    {selected && (
                      <motion.span
                        layoutId={`inline-pill-${pillGroupId}`}
                        transition={CRAFT_SPRING}
                        className="absolute inset-0 rounded-xl bg-accent"
                      />
                    )}
                    <span className="relative z-10 min-w-0 flex-1">
                      <span className="block">{option.label}</span>
                      {option.description && (
                        <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                          {option.description}
                        </span>
                      )}
                    </span>
                    {selected && (
                      <Check
                        className="relative z-10 size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

export interface SlidingPillOption<T extends string> {
  value: T
  label: string
  badge?: string | number
}

/**
 * Compact sliding segmented control with shared-element spring pill.
 */
export function SlidingPillTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  size = 'md',
}: {
  options: SlidingPillOption<T>[]
  value: T
  onChange: (next: T) => void
  ariaLabel: string
  className?: string
  size?: 'sm' | 'md'
}) {
  const groupId = useId()
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl border border-border/80 bg-secondary/75 p-1',
        className,
      )}
    >
      {options.map(option => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs',
              active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {active && (
              <motion.span
                layoutId={`sliding-tab-${groupId}`}
                transition={CRAFT_SPRING}
                className="absolute inset-0 rounded-lg bg-card shadow-sm ring-1 ring-border/70"
              />
            )}
            <span className="relative z-10">{option.label}</span>
            {option.badge !== undefined && (
              <span className="relative z-10 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                {option.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Connected 4-node progress track inspired by @dev_ya onboarding sheet.
 */
export function StepProgressTrack({
  steps,
  activeIndex,
  failed = false,
  className,
}: {
  steps: string[]
  activeIndex: number
  failed?: boolean
  className?: string
}) {
  const clamped = Math.max(0, Math.min(steps.length - 1, activeIndex))
  const ratio = steps.length > 1 ? (clamped / (steps.length - 1)) * 100 : 100

  return (
    <div className={cn('flex flex-col gap-2', className)} aria-label="处理阶段进度">
      <div className="relative flex items-center justify-between px-1">
        <div className="absolute left-3 right-3 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-border" />
        <motion.div
          className={cn(
            'absolute left-3 top-1/2 h-[2px] -translate-y-1/2 rounded-full',
            failed ? 'bg-destructive' : 'bg-primary',
          )}
          initial={false}
          animate={{ width: `calc((100% - 24px) * ${ratio / 100})` }}
          transition={CRAFT_SPRING}
        />
        {steps.map((step, idx) => {
          const done = idx < clamped
          const active = idx === clamped
          return (
            <div key={step} className="relative z-10 flex flex-col items-center">
              <motion.span
                animate={{ scale: active ? 1.1 : 1 }}
                transition={CRAFT_SPRING}
                className={cn(
                  'grid size-5 place-items-center rounded-full border text-[10px] font-semibold transition-colors',
                  done && 'border-primary bg-primary text-primary-foreground',
                  active && !failed && 'border-primary bg-card text-primary ring-4 ring-primary/15',
                  active && failed && 'border-destructive bg-destructive text-destructive-foreground',
                  !done && !active && 'border-border bg-card text-muted-foreground',
                )}
              >
                {done ? <Check className="size-3" /> : idx + 1}
              </motion.span>
            </div>
          )
        })}
      </div>
      <div className="grid gap-1 text-center" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((step, idx) => (
          <span
            key={step}
            className={cn(
              'truncate text-[11px]',
              idx === clamped
                ? failed
                  ? 'font-medium text-destructive'
                  : 'font-medium text-foreground'
                : idx < clamped
                  ? 'text-foreground/75'
                  : 'text-muted-foreground',
            )}
          >
            {step}
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * Auto-collapsing completed group to keep active workspace calm.
 */
export function CollapsibleDoneGroup({
  title,
  count,
  defaultOpen = false,
  children,
  className,
}: {
  title?: string
  count: number
  defaultOpen?: boolean
  children: React.ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  if (count <= 0) return null
  return (
    <div className={cn('rounded-2xl border border-border/80 bg-card/75', className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:bg-[hsl(var(--surface-hover))]"
      >
        <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span>{title || '已完成'}</span>
          <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] tabular-nums text-foreground/75">
            {count}
          </span>
        </span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={CRAFT_SPRING} className="text-muted-foreground">
          <ChevronDown className="size-4" aria-hidden="true" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="border-t border-border/70 px-3 py-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
