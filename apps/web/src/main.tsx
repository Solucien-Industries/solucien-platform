import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@solucien/ui/styles.css';
import './web.css';
import { AuthProvider } from '@solucien/auth/react';
import { I18nProvider, ThemeProvider, ToastProvider } from '@solucien/ui';
import { api } from './api';
import { PlatformProvider } from './platform';
import { App } from './App';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><I18nProvider><ThemeProvider><ToastProvider><PlatformProvider><AuthProvider client={api}><BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><App /></BrowserRouter></AuthProvider></PlatformProvider></ToastProvider></ThemeProvider></I18nProvider></StrictMode>,
);
