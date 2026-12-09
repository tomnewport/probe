/**
 * Recent logs for feedback reports (#85): the last few console messages and uncaught errors,
 * kept in memory only (never stored), so a report can say what the app was doing.
 */

export type LogLevel = 'error' | 'warn' | 'info' | 'log'

export interface LogEntry {
  /** Epoch ms. */
  at: number
  level: LogLevel
  message: string
}

export interface LogBuffer {
  add(level: LogLevel, message: string, at?: number): void
  /** The kept entries, oldest first. */
  entries(): LogEntry[]
}

/** The most messages kept: a report includes up to this many. */
export const LOG_LIMIT = 50
/** Longest message kept, in characters, so one huge message can't crowd out the rest. */
const MESSAGE_LIMIT = 500

export function createLogBuffer(limit = LOG_LIMIT, now: () => number = Date.now): LogBuffer {
  const kept: LogEntry[] = []
  return {
    add(level, message, at = now()) {
      kept.push({ at, level, message: message.length > MESSAGE_LIMIT ? `${message.slice(0, MESSAGE_LIMIT)}…` : message })
      if (kept.length > limit) kept.splice(0, kept.length - limit)
    },
    entries: () => [...kept],
  }
}

/** One console argument as text. */
export function formatLogArg(arg: unknown): string {
  if (typeof arg === 'string') return arg
  if (arg instanceof Error) return `${arg.name}: ${arg.message}`
  try {
    return JSON.stringify(arg) ?? String(arg)
  } catch {
    return String(arg)
  }
}

export interface LogSource {
  console: Pick<Console, LogLevel>
  addEventListener(type: 'error' | 'unhandledrejection', listener: (event: Event) => void): void
}

/**
 * Copies console messages and uncaught errors into `buffer`. Each console method still does
 * what it did before.
 */
export function captureLogs(source: LogSource, buffer: LogBuffer): void {
  for (const level of ['error', 'warn', 'info', 'log'] as const) {
    const original = source.console[level].bind(source.console)
    source.console[level] = (...args: unknown[]) => {
      try {
        buffer.add(level, args.map(formatLogArg).join(' '))
      } catch {
        // Never let logging break the app.
      }
      original(...args)
    }
  }
  source.addEventListener('error', (event) => {
    const e = event as ErrorEvent
    buffer.add('error', `Uncaught ${e.error ? formatLogArg(e.error) : e.message}`)
  })
  source.addEventListener('unhandledrejection', (event) => {
    buffer.add('error', `Unhandled rejection: ${formatLogArg((event as PromiseRejectionEvent).reason)}`)
  })
}
