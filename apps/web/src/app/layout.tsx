import type { Metadata } from 'next';
import { Hind_Siliguri, Inter } from 'next/font/google';
import { Toaster } from 'sonner';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const hindSiliguri = Hind_Siliguri({
  subsets: ['bengali', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-hind-siliguri',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Biznex ERP — Multi-Business Commerce & Manufacturing ERP',
    template: '%s | Biznex ERP',
  },
  description:
    'From Raw Materials to Real Profit — Unified Multi-Business E-Commerce, Offline POS & Manufacturing ERP Platform.',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${hindSiliguri.variable}`}>
      <body className="min-h-screen antialiased">
        <LocaleProvider>
          {children}
          <Toaster richColors position="top-right" />
        </LocaleProvider>
      </body>
    </html>
  );
}
