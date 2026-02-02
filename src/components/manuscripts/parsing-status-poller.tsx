'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Loader2 } from 'lucide-react';

interface ParsingStatusPollerProps {
  manuscriptId: string;
  initialStatus: string;
}

export function ParsingStatusPoller({ manuscriptId, initialStatus }: ParsingStatusPollerProps) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [elapsedTime, setElapsedTime] = useState(0);

  useEffect(() => {
    // If not parsing, don't poll
    if (status !== 'PARSING') {
      return;
    }

    console.log('[Polling] Starting status polling for manuscript:', manuscriptId);

    let pollCount = 0;
    let startTime = Date.now();

    // Update elapsed time every second
    const timerInterval = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    // Poll every 2 seconds
    const pollInterval = setInterval(async () => {
      pollCount++;
      console.log(`[Polling] Check #${pollCount} for manuscript ${manuscriptId}`);

      try {
        const response = await fetch(`/api/manuscripts/${manuscriptId}/status`);

        if (!response.ok) {
          console.error('[Polling] Failed to fetch status:', response.status);
          return;
        }

        const data = await response.json();
        console.log('[Polling] Status:', data.parseStatus);

        setStatus(data.parseStatus);

        // If parsing is complete, refresh the page to show results
        if (data.isComplete) {
          console.log('[Polling] Parsing complete! Refreshing page...');
          clearInterval(pollInterval);
          clearInterval(timerInterval);
          router.refresh();
        }
      } catch (error) {
        console.error('[Polling] Error fetching status:', error);
      }
    }, 2000);

    // Cleanup on unmount
    return () => {
      clearInterval(pollInterval);
      clearInterval(timerInterval);
    };
  }, [manuscriptId, status, router]);

  // Only render if still parsing
  if (status !== 'PARSING') {
    return null;
  }

  return (
    <Alert className="mb-8 border-blue-500 bg-blue-50">
      <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
      <AlertTitle className="text-blue-800">Parsing in Progress</AlertTitle>
      <AlertDescription className="text-blue-700">
        <div className="space-y-2">
          <p>
            Your manuscript is being analyzed with AI-powered parsing. This typically takes 10-30 seconds.
          </p>
          <p className="text-sm">
            Elapsed time: {elapsedTime}s
          </p>
          <p className="text-xs text-blue-600">
            The page will automatically refresh when parsing is complete.
          </p>
        </div>
      </AlertDescription>
    </Alert>
  );
}
