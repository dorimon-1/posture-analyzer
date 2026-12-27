import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Posture Analyzer — 4-Photo Standing Posture Assessment',
  description:
    'Private, zero-LLM standing posture assessment with client-side pose landmarking, deterministic biomechanics scoring, and longitudinal tracking.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
