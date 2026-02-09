'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { Loader2, FlaskConical } from 'lucide-react';

interface VerificationStatusPollerProps {
  manuscriptId: string;
  initialStatus: string;
}

interface VerificationStatus {
  status: string;
  progress: number;
  totalCitations: number;
  processedCount: number;
  sourcesRetrieved: number;
  sourcesFailed: number;
  elapsedSeconds: number;
  isComplete: boolean;
}

export function VerificationStatusPoller({
  manuscriptId,
  initialStatus,
}: VerificationStatusPollerProps) {
  const router = useRouter();
  const [status, setStatus] = useState<VerificationStatus | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);

  useEffect(() => {
    // If not running, don't poll
    if (initialStatus !== 'RUNNING' && initialStatus !== 'QUEUED') {
      return;
    }

    console.log('[Verification Polling] Starting status polling for manuscript:', manuscriptId);

    let pollCount = 0;
    let startTime = Date.now();

    // Update elapsed time every second
    const timerInterval = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    // Poll every 3 seconds
    const pollInterval = setInterval(async () => {
      pollCount++;
      console.log(`[Verification Polling] Check #${pollCount} for manuscript ${manuscriptId}`);

      try {
        const response = await fetch(`/api/manuscripts/${manuscriptId}/verification-status`);

        if (!response.ok) {
          console.error('[Verification Polling] Failed to fetch status:', response.status);
          return;
        }

        const data: VerificationStatus = await response.json();
        console.log(
          '[Verification Polling] Status:',
          data.status,
          `(${data.processedCount}/${data.totalCitations})`
        );

        setStatus(data);

        // If verification is complete, refresh the page to show results
        if (data.isComplete) {
          console.log('[Verification Polling] Verification complete! Refreshing page...');
          clearInterval(pollInterval);
          clearInterval(timerInterval);
          router.refresh();
        }
      } catch (error) {
        console.error('[Verification Polling] Error fetching status:', error);
      }
    }, 3000);

    // Cleanup on unmount
    return () => {
      clearInterval(pollInterval);
      clearInterval(timerInterval);
    };
  }, [manuscriptId, initialStatus, router]);

  // Only render if still running
  if (initialStatus !== 'RUNNING' && initialStatus !== 'QUEUED') {
    return null;
  }

  const progressPercent = status ? status.progress : 0;

  return (
    <Alert className="mb-8 border-purple-500 bg-purple-50">
      <Loader2 className="h-4 w-4 animate-spin text-purple-600" />
      <AlertTitle className="text-purple-800 flex items-center gap-2">
        <FlaskConical className="h-4 w-4" />
        Verifying Claims
      </AlertTitle>
      <AlertDescription className="text-purple-700">
        <div className="space-y-3">
          <p>
            Retrieving full-text sources and verifying manuscript claims using AI-powered analysis.
          </p>

          {status && (
            <>
              <div className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>Progress</span>
                  <span className="font-medium">
                    {status.processedCount} / {status.totalCitations} citations
                  </span>
                </div>
                <Progress value={progressPercent} className="h-2" />
              </div>

              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-purple-600">Sources retrieved:</span>{' '}
                  <span className="font-medium">{status.sourcesRetrieved}</span>
                </div>
                <div>
                  <span className="text-purple-600">Claims verified:</span>{' '}
                  <span className="font-medium">{status.processedCount}</span>
                </div>
              </div>
            </>
          )}

          <p className="text-sm">
            Elapsed time: {Math.floor(elapsedTime / 60)}m {elapsedTime % 60}s
          </p>
          <p className="text-xs text-purple-600">
            The page will automatically refresh when verification is complete.
          </p>
        </div>
      </AlertDescription>
    </Alert>
  );
}
