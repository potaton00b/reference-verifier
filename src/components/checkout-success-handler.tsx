'use client';

import { useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { handleCheckoutSuccess } from '@/app/billing/actions';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';

export function CheckoutSuccessHandler() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<'processing' | 'success' | 'error' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sessionId = searchParams.get('session_id');

    if (sessionId && !status) {
      setStatus('processing');

      handleCheckoutSuccess(sessionId)
        .then((result) => {
          if (result.success) {
            setStatus('success');
            // Remove session_id from URL after processing
            setTimeout(() => {
              router.replace('/billing');
            }, 2000);
          } else {
            setStatus('error');
            setError(result.error || 'Unknown error');
          }
        })
        .catch((err) => {
          setStatus('error');
          setError(err.message || 'Failed to process checkout');
        });
    }
  }, [searchParams, status, router]);

  if (!status) {
    return null;
  }

  if (status === 'processing') {
    return (
      <Alert className="mb-6">
        <Loader2 className="h-4 w-4 animate-spin" />
        <AlertTitle>Processing your subscription...</AlertTitle>
        <AlertDescription>
          Please wait while we confirm your payment.
        </AlertDescription>
      </Alert>
    );
  }

  if (status === 'success') {
    return (
      <Alert className="mb-6 border-green-600 bg-green-50 dark:bg-green-950">
        <CheckCircle2 className="h-4 w-4 text-green-600" />
        <AlertTitle className="text-green-600">Subscription Activated!</AlertTitle>
        <AlertDescription className="text-green-600">
          Welcome to PRO! Your subscription is now active.
        </AlertDescription>
      </Alert>
    );
  }

  if (status === 'error') {
    return (
      <Alert className="mb-6 border-destructive">
        <XCircle className="h-4 w-4" />
        <AlertTitle>Processing Error</AlertTitle>
        <AlertDescription>
          {error || 'There was an error processing your subscription. Please contact support.'}
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}
