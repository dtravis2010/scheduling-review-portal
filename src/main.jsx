import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './ui/tokens.css'
import './index.css'
import Home from './Home.jsx'
import FeedbackHost from './ui/FeedbackHost.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Home />
    <FeedbackHost />
  </StrictMode>,
)
