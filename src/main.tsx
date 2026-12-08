import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import AppErrorBoundary from './components/AppErrorBoundary'
import KitchenTerminal from './components/KitchenTerminal'
import './App.css'
import './mobileWaiter.css'
import './posDesign.css'
import './adminDesign.css'
import './posHistory.css'
import './posKeyboard.css'
import './posOperations.css'
import { isNativeMobile } from './services/capacitor'
import { prepareMobileData } from './services/dataStore'

if (isNativeMobile()) document.documentElement.classList.add('waiter-mobile')

void prepareMobileData().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>{/^\/kitchen\/?$/.test(window.location.pathname) ? <KitchenTerminal /> : <App />}</AppErrorBoundary>
    </StrictMode>,
  )
})
