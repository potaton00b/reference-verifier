'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { startReferenceEnrichment } from '@/app/manuscripts/[id]/actions';
import { Loader2, CheckCircle2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface VerifyManuscriptButtonProps {
  manuscriptId: string;
  parseStatus: string;
  enrichmentStatus?: string;
}

export function VerifyManuscriptButton({
  manuscriptId,
  parseStatus,
  enrichmentStatus,
}: VerifyManuscriptButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();

  // Reset loading state when enrichment status changes
  // This ensures the button state syncs with the actual enrichment status
  useEffect(() => {
    if (enrichmentStatus === 'RUNNING' || enrichmentStatus === 'PENDING' || enrichmentStatus === 'COMPLETED' || enrichmentStatus === 'FAILED') {
      setIsLoading(false);
    }
  }, [enrichmentStatus]);

  const handleVerify = async () => {
    setIsLoading(true);

    try {
      const result = await startReferenceEnrichment(manuscriptId);

      if (result.success) {
        toast({
          title: 'Enrichment Started',
          description: 'Reference enrichment has been initiated in the background.',
        });
      } else {
        toast({
          title: 'Error',
          description: result.error || 'Failed to start enrichment',
          variant: 'destructive',
        });
        setIsLoading(false);
      }
    } catch (error) {
      console.error('Error starting enrichment:', error);
      toast({
        title: 'Error',
        description: 'An unexpected error occurred',
        variant: 'destructive',
      });
      setIsLoading(false);
    }
  };

  // Button states
  const isParsing = parseStatus === 'PENDING' || parseStatus === 'PARSING';
  const isParseFailed = parseStatus === 'FAILED';
  const isEnrichmentRunning = enrichmentStatus === 'RUNNING' || enrichmentStatus === 'PENDING';
  const isDisabled = isParsing || isParseFailed || isEnrichmentRunning || isLoading;

  // Button text
  let buttonText = 'Verify Manuscript';
  if (isParsing) {
    buttonText = 'Parsing in progress...';
  } else if (isParseFailed) {
    buttonText = 'Parse failed';
  } else if (isEnrichmentRunning) {
    buttonText = 'Enrichment in progress...';
  } else if (isLoading) {
    buttonText = 'Starting enrichment...';
  }

  return (
    <Button
      onClick={handleVerify}
      disabled={isDisabled}
      size="lg"
      className="w-full sm:w-auto"
    >
      {(isLoading || isEnrichmentRunning) && (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      )}
      {parseStatus === 'COMPLETED' && !isLoading && !isEnrichmentRunning && (
        <CheckCircle2 className="mr-2 h-4 w-4" />
      )}
      {buttonText}
    </Button>
  );
}
