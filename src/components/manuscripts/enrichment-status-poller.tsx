'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { Loader2 } from 'lucide-react';

interface EnrichmentStatusPollerProps {
  manuscriptId: string;
  initialStatus: string;
}

interface EnrichmentStatus {
  status: string;
  progress: number;
  totalReferences: number;
  processedCount: number;
  successfulDOI: number;
  successfulPMCID: number;
  failedDOI: number;
  failedPMCID: number;
  isComplete: boolean;
}

export function EnrichmentStatusPoller({
  manuscriptId,
  initialStatus,
}: EnrichmentStatusPollerProps) {
  const router = useRouter();
  const [status, setStatus] = useState<EnrichmentStatus | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);

  useEffect(() => {
    // If not running, don't poll
    if (initialStatus !== 'RUNNING' && initialStatus !== 'PENDING') {
      return;
    }

    console.log('[Enrichment Polling] Starting status polling for manuscript:', manuscriptId);

    let pollCount = 0;
    let startTime = Date.now();

    // Update elapsed time every second
    const timerInterval = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    // Poll every 3 seconds
    const pollInterval = setInterval(async () => {
      pollCount++;
      console.log(`[Enrichment Polling] Check #${pollCount} for manuscript ${manuscriptId}`);

      try {
        const response = await fetch(`/api/manuscripts/${manuscriptId}/enrichment-status`);

        if (!response.ok) {
          console.error('[Enrichment Polling] Failed to fetch status:', response.status);
          return;
        }

        const data: EnrichmentStatus = await response.json();
        console.log('[Enrichment Polling] Status:', data.status, `(${data.processedCount}/${data.totalReferences})`);

        setStatus(data);

        // If enrichment is complete, refresh the page to show results
        if (data.isComplete) {
          console.log('[Enrichment Polling] Enrichment complete! Refreshing page...');
          clearInterval(pollInterval);
          clearInterval(timerInterval);
          router.refresh();
        }
      } catch (error) {
        console.error('[Enrichment Polling] Error fetching status:', error);
      }
    }, 3000);

    // Cleanup on unmount
    return () => {
      clearInterval(pollInterval);
      clearInterval(timerInterval);
    };
  }, [manuscriptId, initialStatus, router]);

  // Only render if still running
  if (initialStatus !== 'RUNNING' && initialStatus !== 'PENDING') {
    return null;
  }

  const progressPercent = status ? status.progress * 100 : 0;

  return (
    <Alert className="mb-8 border-blue-500 bg-blue-50">
      <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
      <AlertTitle className="text-blue-800">Enriching References</AlertTitle>
      <AlertDescription className="text-blue-700">
        <div className="space-y-3">
          <p>
            Enriching references with DOI and PMCID identifiers from Crossref and PMC databases.
          </p>

          {status && (
            <>
              <div className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>Progress</span>
                  <span className="font-medium">
                    {status.processedCount} / {status.totalReferences} references
                  </span>
                </div>
                <Progress value={progressPercent} className="h-2" />
              </div>

              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-blue-600">DOIs found:</span>{' '}
                  <span className="font-medium">{status.successfulDOI}</span>
                </div>
                <div>
                  <span className="text-blue-600">PMCIDs found:</span>{' '}
                  <span className="font-medium">{status.successfulPMCID}</span>
                </div>
              </div>
            </>
          )}

          <p className="text-sm">
            Elapsed time: {Math.floor(elapsedTime / 60)}m {elapsedTime % 60}s
          </p>
          <p className="text-xs text-blue-600">
            The page will automatically refresh when enrichment is complete.
          </p>
        </div>
      </AlertDescription>
    </Alert>
  );
}
