import { Link, Route, Routes } from 'react-router-dom'
import './App.css'
import { Layout } from './components/Layout'
import { AllCardsPage } from './pages/AllCardsPage'
import { DeckDetailPage } from './pages/DeckDetailPage'
import { DecksPage } from './pages/DecksPage'
import { SettingsPage } from './pages/SettingsPage'
import { StudySessionPage } from './pages/StudySessionPage'

function NotFoundPage() {
  return (
    <section className="page">
      <div className="card empty-state">
        <h1 className="page__title">صفحه پیدا نشد</h1>
        <p className="meta">نشانی وارد شده معتبر نیست یا این صفحه حذف شده است.</p>
        <Link className="button button--primary" to="/">
          بازگشت به مجموعه‌ها
        </Link>
      </div>
    </section>
  )
}

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DecksPage />} />
        <Route path="decks/:deckId" element={<DeckDetailPage />} />
        <Route path="study/:deckId" element={<StudySessionPage />} />
        <Route path="cards" element={<AllCardsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

export default App
