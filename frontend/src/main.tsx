import React from 'react'
import {createRoot} from 'react-dom/client'
import './style.css'
import App from './App'
import { ThemeProvider } from './context/ThemeContext'

const container = document.getElementById('root')

// Disable default browser context menu (reload & inspect element)
window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

// Disable macOS/WebKit auto-capitalization, autocorrect, and spellcheck globally on inputs
document.addEventListener('focusin', (e) => {
  const target = e.target as HTMLElement;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
    if (!target.hasAttribute('autocapitalize')) target.setAttribute('autocapitalize', 'none');
    if (!target.hasAttribute('autocorrect')) target.setAttribute('autocorrect', 'off');
    if (!target.hasAttribute('spellcheck')) target.setAttribute('spellcheck', 'false');
    if (!target.hasAttribute('autocomplete') && (target as HTMLInputElement).type !== 'password') {
      target.setAttribute('autocomplete', 'off');
    }
  }
}, true);

const root = createRoot(container!)

root.render(
    <React.StrictMode>
        <ThemeProvider>
            <App/>
        </ThemeProvider>
    </React.StrictMode>
)
