import { useCallback, useEffect } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useLeitner } from '../state/leitnerContext'
import { StorageBanner } from './StorageBanner'

const NAV_ITEMS = [
  { to: '/', label: 'مجموعه‌ها', end: true },
  { to: '/cards', label: 'همه کارت‌ها', end: false },
  { to: '/settings', label: 'تنظیمات', end: false },
] as const

const TEXT_ENTRY_SELECTOR = [
  'input',
  'textarea',
  'select',
  '[contenteditable]',
].join(',')

function navLinkClassName({ isActive }: { isActive: boolean }): string {
  return isActive ? 'nav-link nav-link--active' : 'nav-link'
}

function tabLinkClassName({ isActive }: { isActive: boolean }): string {
  return isActive ? 'tab-link tab-link--active' : 'tab-link'
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }

  return (
    target.closest(TEXT_ENTRY_SELECTOR) !== null ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

export function Layout() {
  const { actions, canUndo, canRedo } = useLeitner()

  const handleKeyDown = useCallback(
    (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey) ||
        isTextEntryTarget(event.target)
      ) {
        return
      }

      if (event.code === 'KeyZ') {
        if (event.shiftKey) {
          if (canRedo) {
            event.preventDefault()
            actions.redo()
          }
          return
        }

        if (canUndo) {
          event.preventDefault()
          actions.undo()
        }
        return
      }

      if (event.code === 'KeyY' && !event.shiftKey && canRedo) {
        event.preventDefault()
        actions.redo()
      }
    },
    [actions, canRedo, canUndo],
  )

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [handleKeyDown])

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        رفتن به محتوای اصلی
      </a>

      <header className="app-header">
        <div className="app-header__inner">
          <NavLink className="app-brand" to="/" end>
            جعبه لایتنر
          </NavLink>
          <nav className="app-nav" aria-label="ناوبری اصلی">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                className={navLinkClassName}
                end={item.end}
                to={item.to}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div
            aria-label="تاریخچهٔ پاسخ‌های جلسه"
            className="history-controls"
            role="group"
          >
            <button
              aria-keyshortcuts="Control+Z Meta+Z"
              className="button button--ghost button--compact"
              disabled={!canUndo}
              onClick={actions.undo}
              title="واگرد (Ctrl+Z)"
              type="button"
            >
              واگرد
            </button>
            <button
              aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Y Meta+Shift+Z"
              className="button button--ghost button--compact"
              disabled={!canRedo}
              onClick={actions.redo}
              title="از نو (Ctrl+Y)"
              type="button"
            >
              از نو
            </button>
          </div>
        </div>
      </header>

      <StorageBanner />

      <main className="app-main" id="main" tabIndex={-1}>
        <Outlet />
      </main>

      <nav className="tab-bar" aria-label="ناوبری موبایل">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            className={tabLinkClassName}
            end={item.end}
            to={item.to}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
