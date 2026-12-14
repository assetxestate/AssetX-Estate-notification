import React, { Suspense, lazy, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import './theme.css'

const App = lazy(() => import('./App.jsx'))
const LoginPage = lazy(() => import('./LoginPage.jsx'))
const AssessPage = lazy(() => import('./AssessPage.jsx'))
const DiaryPage = lazy(() => import('./DiaryPage.jsx'))
const FinanceSharePage = lazy(() => import('./FinanceSharePage.jsx'))
const AUTH_STORAGE_VERSION = 'assetx-auth-2026-09-11'
// ลิงก์ชั่วคราวให้ผู้จัดการดูหน้าสรุปรายได้สุทธิ (/finance/share/<รหัส>) — สาธารณะเหมือน /assess: ตรวจ PIN ที่เซิร์ฟเวอร์ ไม่ผ่านด่านล็อกอิน
const isFinanceShare = () => window.location.pathname.startsWith('/finance/share/')

function PageLoading() {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--ax-bg)', color: 'var(--ax-text-sec)' }}>
      กำลังโหลด...
    </div>
  )
}

function Root() {
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [checkingSession, setCheckingSession] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [sessionAttempt, setSessionAttempt] = useState(0)
  useEffect(() => {
    if (window.location.pathname === '/assess' || isFinanceShare()) return
    let cancelled = false
    setCheckingSession(true)
    setSessionError('')
    fetch('/api/login', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok && response.status !== 401) throw new Error(data.error || 'ตรวจเซสชันไม่สำเร็จ')
        if (!cancelled) setIsLoggedIn(response.ok && data.authenticated === true)
      })
      .catch((error) => { if (!cancelled) setSessionError(error.message || 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้') })
      .finally(() => { if (!cancelled) setCheckingSession(false) })
    return () => { cancelled = true }
  }, [sessionAttempt])
  const handleLogin = (remember) => {
    localStorage.setItem('assetx_auth_version', AUTH_STORAGE_VERSION)
    if (remember) localStorage.setItem('assetx_auth_remember', 'true')
    else {
      localStorage.removeItem('assetx_auth_remember')
      sessionStorage.setItem('assetx_auth', 'true')
    }
    setIsLoggedIn(true)
  }

  const handleLogout = async () => {
    sessionStorage.removeItem('assetx_auth')
    localStorage.removeItem('assetx_auth_remember')
    localStorage.removeItem('assetx_auth_version')
    setIsLoggedIn(false)
    await fetch('/api/logout', { method: 'POST' }).catch(() => {})
  }

  // หน้าประเมินออนไลน์สาธารณะ — bypass login โดยตั้งใจ ไม่ผ่าน auth gate เลย
  if (window.location.pathname === '/assess') return <AssessPage />
  if (isFinanceShare()) return <FinanceSharePage />
  if (checkingSession) return <PageLoading />
  if (sessionError) return <main><p role="alert">{sessionError}</p><button onClick={() => setSessionAttempt((value) => value + 1)}>ลองใหม่</button></main>

  if (!isLoggedIn) return <LoginPage onLogin={handleLogin} />

  // ไดอารี่งาน — หน้าแยกหลังล็อกอินของแอป (ไม่ต้องมีบัญชี claude.ai) · เข้าจากปุ่มในแอปหรือปุ่ม /diary ในเทเลแกรม
  if (window.location.pathname === '/diary') return <DiaryPage onLogout={handleLogout} />

  const initialView = window.location.pathname === '/marketing'
    ? 'marketing'
    : window.location.pathname === '/land-docs'
      ? 'landdocs'
      : window.location.pathname === '/finance'
        ? 'finance'
        : 'main'

  return <App initialView={initialView} onLogout={handleLogout} />
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense fallback={<PageLoading />}>
      <Root />
    </Suspense>
  </React.StrictMode>
)
