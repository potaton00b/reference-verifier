'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { startClaimVerification } from '@/app/manuscripts/[id]/actions';
import { Loader2, FlaskConical } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface VerifyClaimsButtonProps {
  manuscriptId: string;
  enrichmentStatus?: string;
  verificationStatus?: string | null;
}

export function VerifyClaimsButton({
  manuscriptId,
  enrichmentStatus,
  verificationStatus,
}: VerifyClaimsButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();

  // Reset loading state when verification status changes
  useEffect(() => {
    if (
      verificationStatus === 'RUNNING' ||
      verificationStatus === 'QUEUED' ||
      verificationStatus === 'SUCCEEDED' ||
      verificationStatus === 'FAILED'
    ) {
      setIsLoading(false);
    }
  }, [verificationStatus]);

  const handleVerify = async () => {
    setIsLoading(true);

    try {
      const result = await startClaimVerification(manuscriptId);

      if (result.success) {
        toast({
          title: 'Verification Started',
          description: 'Claim verification has been initiated in the background.',
        });
      } else {
        toast({
          title: 'Error',
          description: result.error || 'Failed to start verification',
          variant: 'destructive',
        });
        setIsLoading(false);
      }
    } catch (error) {
      console.error('Error starting verification:', error);
      toast({
        title: 'Error',
        description: 'An unexpected error occurred',
        variant: 'destructive',
      });
      setIsLoading(false);
    }
  };

  // Button states
  const isEnrichmentComplete = enrichmentStatus === 'COMPLETED';
  const isVerificationRunning =
    verificationStatus === 'RUNNING' || verificationStatus === 'QUEUED';
  const isVerificationComplete = verificationStatus === 'SUCCEEDED';
  const isDisabled =
    !isEnrichmentComplete || isVerificationRunning || isLoading || isVerificationComplete;

  // Button text
  let buttonText = 'Start Claim Verification';
  if (!isEnrichmentComplete) {
    buttonText = 'Complete enrichment first';
  } else if (isVerificationRunning) {
    buttonText = 'Verification in progress...';
  } else if (isLoading) {
    buttonText = 'Starting verification...';
  } else if (isVerificationComplete) {
    buttonText = 'Verification Complete';
  }

  return (
    <Button
      onClick={handleVerify}
      disabled={isDisabled}
      size="lg"
      className="w-full sm:w-auto"
      variant={isVerificationComplete ? 'outline' : 'default'}
    >
      {(isLoading || isVerificationRunning) && (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      )}
      {!isLoading && !isVerificationRunning && isEnrichmentComplete && (
        <FlaskConical className="mr-2 h-4 w-4" />
      )}
      {buttonText}
    </Button>
  );
}
