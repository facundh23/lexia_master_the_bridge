import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Link from 'next/link';
import { readLegalDoc, type LegalSlug } from '@/lib/legalDocs';

export async function LegalPage({ slug }: { slug: LegalSlug }) {
  const content = await readLegalDoc(slug);
  return (
    <article className="prose prose-sm mx-auto max-w-3xl px-4 py-8 prose-table:text-xs">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Enlaces internos con navegación de Next; los externos, en otra pestaña.
          a: ({ href = '', children }) =>
            href.startsWith('/') ? (
              <Link href={href}>{children}</Link>
            ) : (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ),
          table: (props) => (
            <div className="overflow-x-auto">
              <table {...props} />
            </div>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </article>
  );
}
