'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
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

  root.dataset.theme = theme.mode;
  root.style.colorScheme = theme.mode;
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentTheme, setCurrentTheme] = useState<AppTheme>(APP_THEMES[0]);

  useEffect(() => {
    const saved = localStorage.getItem('ilmify-theme');
    const theme = APP_THEMES.find((t) => t.id === saved) ?? APP_THEMES[0];
    setCurrentTheme(theme);
    applyTheme(theme);
  }, []);

  const setThemeById = useCallback((id: string) => {
    const found = APP_THEMES.find((t) => t.id === id);
    if (!found) return;

    setCurrentTheme(found);
    applyTheme(found);
    localStorage.setItem('ilmify-theme', id);
  }, []);

  const value = useMemo(
    () => ({ currentTheme, setThemeById, themes: APP_THEMES }),
    [currentTheme, setThemeById]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};
