import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// AI Act art. 50.2: la página contiene texto generado por IA (cada mensaje lo marca con
// data-ai-generated). Este meta lo declara a nivel de documento.
export const metadata: Metadata = {
  other: { 'ai-generated': 'true' },
};

export default function ChatLayout({ children }: { children: ReactNode }) {
  return children;
}
