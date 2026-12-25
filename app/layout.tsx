import type { Metadata, Viewport } from 'next';
import { Barlow_Condensed, Inter } from 'next/font/google';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { PwaUpdate } from '@/components/pwa-update';
import { HubProvider } from '@/lib/store';
import './globals.css';

const display = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
});
const sans = Inter({ subsets: ['latin'], variable: '--font-sans' });
// Edo SZ (Vic Fieger, licença gratuita para uso pessoal e comercial,
// ver public/fonts/EDO-SZ-LICENSE.txt): brush decorativa só para títulos.
// Números, tabelas, formulários e texto corrido seguem em Barlow/Inter.
const title = localFont({
  src: './font/edo-sz.woff2',
  weight: '400',
  variable: '--font-title',
  display: 'swap',
  fallback: ['var(--font-display)', 'sans-serif'],
});

export const metadata: Metadata = {
  title: { default: 'Calangoverso · CalangoTec Baja', template: '%s · Calangoverso' },
  description:
    'Plataforma privada de gestão interna da CalangoTec Baja (Baja SAE, SENAI CIMATEC). Toda equipe tem uma história. A nossa tem um verso.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: { capable: true, title: 'Calangoverso', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = { themeColor: '#0A0A0A', width: 'device-width', initialScale: 1 };

// Tema escuro e densidade compacta são os padrões; aplica as preferências
// salvas antes da pintura (chaves de lib/preferences.ts; o tema lê também
// a chave antiga sem versão, de antes da padronização P3).
// O service worker é registrado por components/pwa-update.tsx (Fase 10:
// aviso de versão nova, sem recarregar sozinho).
const themeScript = `try{var t=localStorage.getItem('calangoverso-theme-v1')||localStorage.getItem('calangoverso-theme');if(t!=='light'){document.documentElement.classList.add('dark')}var d=localStorage.getItem('calangoverso-density-v1');document.documentElement.classList.add(d==='confortavel'?'density-confortavel':'density-compacta')}catch(e){document.documentElement.classList.add('dark','density-compacta')}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={`${display.variable} ${sans.variable} ${title.variable}`} suppressHydrationWarning>
      <body className="font-sans antialiased">
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <HubProvider>{children}</HubProvider>
        <PwaUpdate />
      </body>
    </html>
  );
}
