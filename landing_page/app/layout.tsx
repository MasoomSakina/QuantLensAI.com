import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'MarketLensAI - Adaptive Market Prediction',
  description: 'Systematic capital preservation engine driven by tri-layered meta-labeling.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="scroll-smooth">
      <body className={`${inter.className} bg-brand-background text-brand-textPrimary antialiased`}>
        {children}
      </body>
    </html>
  );
}