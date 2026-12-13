import { NavLink, Outlet } from 'react-router-dom'
import { StorageBanner } from './StorageBanner'

const NAV_ITEMS = [
  { to: '/', label: 'مجموعه‌ها', end: true },
  { to: '/cards', label: 'همه کارت‌ها', end: false },
  { to: '/settings', label: 'تنظیمات', end: false },
] as const

function navLinkClassName({ isActive }: { isActive: boolean }): string {
  return isActive ? 'nav-link nav-link--active' : 'nav-link'
}

function tabLinkClassName({ isActive }: { isActive: boolean }): string {
  return isActive ? 'tab-link tab-link--active' : 'tab-link'
}

export function Layout() {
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
