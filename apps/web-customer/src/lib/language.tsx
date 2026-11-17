import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import vi from '../locales/vi';
import en, { catalogEnglish } from '../locales/en';

export type Language = 'vi' | 'en';
export const translateCatalog = (value: string, language: Language) => language === 'en' ? catalogEnglish[value] ?? value : value;
const KEY = 'salon_customer_language';
const Context = createContext<{ language: Language; setLanguage: (value: Language) => void }>({ language: 'vi', setLanguage: () => {} });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => {
    try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'vi'; } catch { return 'vi'; }
  });
  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem(KEY, language); } catch { /* Storage may be unavailable. */ }
  }, [language]);
  return <Context.Provider value={{ language, setLanguage }}>{children}</Context.Provider>;
}

export function useLanguage() {
  const context = useContext(Context);
  const translateStored = (message: string) => {
    const key = Object.keys(vi).find((k) => vi[k] === message || en[k] === message);
    if (key) return (context.language === 'vi' ? vi : en)[key];
    const passwords: [string, string][] = [
      ['Vui lòng nhập mật khẩu.', 'Please enter a password.'],
      ['Mật khẩu chưa hợp lệ. Tối thiểu 6 ký tự, gồm cả chữ và số.', 'Password must contain at least 6 characters, including letters and numbers.'],
    ];
    const pair = passwords.find(([v, e]) => message === v || message === e);
    return pair ? pair[context.language === 'vi' ? 0 : 1] : message;
  };
  const t = (key: string, values?: string | Record<string, string | number>) => {
    if (typeof values === 'string') return context.language === 'vi' ? key : values;
    const template = (context.language === 'vi' ? vi[key] : en[key]) ?? key;
    return template.replace(/\{(p\d+)\}/g, (match, name: string) => values?.[name] == null ? match : String(values[name]));
  };
  return { ...context, t, translateStored };
}
