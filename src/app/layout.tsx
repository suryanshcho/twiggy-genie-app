import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'Twiggy Genie — Your food, your way', description: 'A thoughtful food ordering companion, powered by your preferences.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
