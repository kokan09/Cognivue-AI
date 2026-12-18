import { useEffect, useState } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import LandingPage from './pages/LandingPage'
import SignInPage from './pages/SignInPage'
import SignUpPage from './pages/SignUpPage'
import HomePage from './pages/HomePage'
import InsightsPage from './pages/InsightsPage'
import { AuthContextProvider } from './Features/auth/auth.context.jsx'
import { YoutubeContextProvider } from './Features/youtube/youtube.context.jsx'
import useAuthContext from './Features/auth/hook/auth.hook.js'
import behaviorTracker from './service/behaviorTracker.js'

function BehaviorTrackerSync() {
  const { user } = useAuthContext()

  useEffect(() => {
    behaviorTracker.setUser(user)
  }, [user])

  return null
}

function getInitialTheme() {
  if (typeof window === 'undefined') return 'dark'
  const stored = window.localStorage.getItem('theme')
  const initialTheme = stored === 'light' || stored === 'dark' ? stored : 'dark'
  document.documentElement.dataset.theme = initialTheme
  return initialTheme
}

function App() {
  const [theme, setTheme] = useState(getInitialTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('theme', theme)
  }, [theme])

  return (
    <AuthContextProvider>
      <BehaviorTrackerSync />
      <YoutubeContextProvider>
        <Routes>
          <Route
            path="/"
            element={<LandingPage theme={theme} setTheme={setTheme} />}
          />

          <Route
            path="/home-page"
            element={<HomePage theme={theme} setTheme={setTheme} />}
          />

          <Route
            path="/home"
            element={<HomePage theme={theme} setTheme={setTheme} />}
          />

          <Route
            path="/sign-in/*"
            element={<SignInPage />}
          />

          <Route
            path="/sign-up/*"
            element={<SignUpPage />}
          />

          <Route
            path="/test-page"
            element={<HomePage theme={theme} setTheme={setTheme} />}
          />

          <Route
            path="/insights"
            element={<InsightsPage theme={theme} setTheme={setTheme} />}
          />

          <Route
            path="*"
            element={<Navigate replace to="/" />}
          />
        </Routes>
      </YoutubeContextProvider>
    </AuthContextProvider>
  )
}

export default App