'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { resetPassword } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LegalFooter } from '@/components/LegalLinks';

const INVALID_LINK = 'El enlace no es válido o ya expiró. Pedí uno nuevo.';

function errorMessage(error: { status: number; code?: string; message?: string }): string {
  if (error.code === 'INVALID_TOKEN') return INVALID_LINK;
  if (error.status === 429) return 'Demasiados intentos. Probá de nuevo más tarde.';
  // El aviso de contraseña filtrada (HIBP) ya viene en español.
  if ((error as { error?: string }).error === 'HIBP_PWNED' && error.message) return error.message;
  return 'No pudimos cambiar la contraseña. Intentá de nuevo.';
}

function ResetForm() {
  const params = useSearchParams();
  const token = params.get('token');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError('');
    setLoading(true);
    try {
      const result = await resetPassword({ newPassword: password, token });
      if (result.error) setError(errorMessage(result.error));
      else setDone(true);
    } catch {
      setError('No pudimos cambiar la contraseña. Intentá de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    return (
      <>
        <p role="status" className="text-sm text-green-700">
          Contraseña cambiada. Cerramos tus sesiones abiertas.
        </p>
        <Link href="/login" className="text-center text-sm text-gray-500 underline">
          Iniciar sesión
        </Link>
      </>
    );
  }

  return (
    <>
      {token ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <Input
            type="password"
            aria-label="Contraseña nueva"
            placeholder="Contraseña nueva (mín. 12 caracteres)"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={12}
            required
          />
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <Button type="submit" disabled={loading}>
            {loading ? 'Guardando...' : 'Cambiar contraseña'}
          </Button>
        </form>
      ) : (
        <p role="alert" className="text-sm text-red-600">
          {INVALID_LINK}
        </p>
      )}
      <Link href="/recuperar" className="text-center text-sm text-gray-500 underline">
        Pedir otro enlace
      </Link>
    </>
  );
}

export default function ResetPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <main className="flex-1 flex items-center justify-center p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Elegí una contraseña nueva</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Suspense>
              <ResetForm />
            </Suspense>
          </CardContent>
        </Card>
      </main>
      <LegalFooter />
    </div>
  );
}
