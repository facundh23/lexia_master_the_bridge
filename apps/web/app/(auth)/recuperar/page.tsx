'use client';

import { useState } from 'react';
import Link from 'next/link';
import { requestPasswordReset } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LegalFooter } from '@/components/LegalLinks';

export default function RecoverPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await requestPasswordReset({
        email,
        redirectTo: `${window.location.origin}/restablecer`,
      });
      if (result.error) {
        setError(
          result.error.status === 429
            ? 'Demasiados intentos. Probá de nuevo más tarde.'
            : 'No pudimos enviar el correo. Intentá de nuevo.',
        );
      } else {
        setSent(true);
      }
    } catch {
      setError('No pudimos enviar el correo. Intentá de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <main className="flex-1 flex items-center justify-center p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Recuperar contraseña</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {sent ? (
              <p role="status" className="text-sm text-green-700">
                Si hay una cuenta con ese email, te enviamos un enlace para cambiar la contraseña.
                Expira en una hora.
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                <Input
                  type="email"
                  aria-label="Email"
                  placeholder="Email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                {error && (
                  <p role="alert" className="text-sm text-red-600">
                    {error}
                  </p>
                )}
                <Button type="submit" disabled={loading}>
                  {loading ? 'Enviando...' : 'Enviar enlace'}
                </Button>
              </form>
            )}
            <Link href="/login" className="text-center text-sm text-gray-500 underline">
              Volver a iniciar sesión
            </Link>
          </CardContent>
        </Card>
      </main>
      <LegalFooter />
    </div>
  );
}
