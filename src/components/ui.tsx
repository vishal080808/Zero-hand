import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export type BadgeTone = 'critical' | 'urgent' | 'normal' | 'neutral' | 'dark'

const badgeStyles: Record<BadgeTone, string> = {
  critical: 'bg-critical-fill text-critical border-critical-line',
  urgent: 'bg-urgent-fill text-urgent border-urgent-line',
  normal: 'bg-success-fill text-success border-success-line',
  neutral: 'bg-inset text-muted border-hairline',
  dark: 'bg-ink text-white border-ink',
}

export function Card({
  children,
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode
}) {
  return (
    <div
      className={`rounded-md border border-hairline bg-surface shadow-none ${className}`}
      {...props}
    >
      {children}
    </div>
  )
}

export function Label({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={`text-[11px] font-semibold uppercase tracking-[0.06em] text-muted ${className}`}
    >
      {children}
    </span>
  )
}

export function Badge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] ${badgeStyles[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'success'

const buttonStyles: Record<ButtonVariant, string> = {
  primary: 'border-ink bg-ink text-white hover:bg-muted',
  secondary: 'border-hairline bg-surface text-ink hover:bg-inset',
  danger: 'border-critical-line bg-critical-fill text-critical hover:bg-[#FBDCDC]',
  success: 'border-success-line bg-success-fill text-success hover:bg-[#DFF7EC]',
}

export function Button({
  variant = 'secondary',
  icon: Icon,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  icon?: LucideIcon
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-md border px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] shadow-none transition-colors focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-muted disabled:cursor-not-allowed disabled:opacity-45 ${buttonStyles[variant]} ${className}`}
      {...props}
    >
      {Icon ? <Icon size={14} strokeWidth={1.75} aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-hairline px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div>
        <Label>{eyebrow}</Label>
        <h2 className="mt-1 text-lg font-semibold tracking-[-0.02em] text-ink">{title}</h2>
        {description ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  )
}
