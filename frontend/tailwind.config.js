/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        tableplus: {
          dark: '#181b1f',
          darker: '#131518',
          sidebar: '#1e2227',
          border: '#2c313a',
          hover: '#282c34',
          accent: '#3b82f6',
          yellow: '#f59e0b',
          green: '#10b981',
          red: '#ef4444',
          text: '#abb2bf',
          bright: '#e5e7eb',
        }
      },
      fontFamily: {
        mono: ['SF Mono', 'Menlo', 'Monaco', 'Courier New', 'monospace'],
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
      }
    },
  },
  plugins: [],
}
