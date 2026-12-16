import { useCallback, useEffect, useState } from 'react';

export type Theme = 'dark' | 'light' | 'glass';

const THEME_KEY = 'procurement_theme';

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'glass') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'dark';
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark' || theme === 'glass');
    root.classList.toggle('theme-glass', theme === 'glass');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        theme === 'glass' ? '#060911' : theme === 'dark' ? '#000000' : '#E6E8EF'
      );
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) =>
      prev === 'light' ? 'dark' : prev === 'dark' ? 'glass' : 'light'
    );
  }, []);

  return { theme, setTheme, toggleTheme };
}
