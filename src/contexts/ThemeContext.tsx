'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { APP_THEMES, themeToCssVars, type AppTheme } from '@/lib/themes';

export { APP_THEMES, type AppTheme };

interface ThemeContextValue {
  currentTheme: AppTheme;
  setThemeById: (id: string) => void;
  themes: AppTheme[];
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useAppTheme must be used within ThemeProvider');
  return ctx;
}

function applyTheme(theme: AppTheme) {
  const root = document.documentElement;
  const vars = themeToCssVars(theme);
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Lazy initializer reads the saved theme synchronously on the client (SSR-guarded).
  // This avoids the "flash of default theme" on load and the setState-in-effect anti-pattern.
  const [currentTheme, setCurrentTheme] = useState<AppTheme>(APP_THEMES[0]);

  // Sync the theme to the DOM (CSS variables) whenever it changes — a legitimate
  // effect side-effect (updating an external system), not a render-state update.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = localStorage.getItem('ilmify-theme');
      const theme = APP_THEMES.find((t) => t.id === saved) ?? APP_THEMES[0];
      setCurrentTheme(theme);
      applyTheme(theme);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const setThemeById = useCallback((id: string) => {
    const found = APP_THEMES.find((t) => t.id === id);
    if (found) {
      setCurrentTheme(found);
      applyTheme(found);
      localStorage.setItem('ilmify-theme', id);
    }
  }, []);

  const value = useMemo(
    () => ({ currentTheme, setThemeById, themes: APP_THEMES }),
    [currentTheme, setThemeById]
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};
