export const THEME_STORAGE_KEY = 'urly-theme'

// Apply the saved preference before first paint, including on direct route visits.
export const themeInitScript = `try {
  if (localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}) === 'light') {
    document.documentElement.dataset.theme = 'light';
  }
} catch {}`
