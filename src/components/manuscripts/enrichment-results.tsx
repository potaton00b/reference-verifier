'use client';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

interface EnrichmentResultsProps {
  enrichmentRun: {
    status: string;
    totalReferences: number;
    successfulDOI: number;
    successfulPMCID: number;
    failedDOI: number;
    failedPMCID: number;
    completedAt?: string;
  };
}

export function EnrichmentResults({ enrichmentRun }: EnrichmentResultsProps) {
  if (enrichmentRun.status !== 'COMPLETED') {
    return null;
  }

  const doiSuccessRate = enrichmentRun.totalReferences > 0
    ? Math.round((enrichmentRun.successfulDOI / enrichmentRun.totalReferences) * 100)
    : 0;

  const pmcidSuccessRate = enrichmentRun.successfulDOI > 0
    ? Math.round((enrichmentRun.successfulPMCID / enrichmentRun.successfulDOI) * 100)
    : 0;

  return (
    <Alert className="mb-8 border-green-500 bg-green-50">
      <CheckCircle2 className="h-4 w-4 text-green-600" />
      <AlertTitle className="text-green-800">Enrichment Complete</AlertTitle>
      <AlertDescription className="text-green-700">
        <div className="space-y-4">
          <p>
            Successfully enriched {enrichmentRun.totalReferences} references with DOI and PMCID identifiers.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Card className="border-green-200 bg-white">
              <CardContent className="pt-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700">DOIs Found</span>
                    <span className="text-2xl font-bold text-green-600">
                      {enrichmentRun.successfulDOI}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500">
                    {doiSuccessRate}% of {enrichmentRun.totalReferences} references
                  </div>
                  {enrichmentRun.failedDOI > 0 && (
                    <div className="flex items-center gap-1 text-xs text-amber-600">
                      <AlertCircle className="h-3 w-3" />
                      {enrichmentRun.failedDOI} not found
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="border-green-200 bg-white">
              <CardContent className="pt-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700">PMCIDs Found</span>
                    <span className="text-2xl font-bold text-green-600">
                      {enrichmentRun.successfulPMCID}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500">
                    {pmcidSuccessRate}% of {enrichmentRun.successfulDOI} articles with DOIs
                  </div>
                  {enrichmentRun.failedPMCID > 0 && (
                    <div className="flex items-center gap-1 text-xs text-amber-600">
                      <AlertCircle className="h-3 w-3" />
                      {enrichmentRun.failedPMCID} not in PMC
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {enrichmentRun.completedAt && (
            <p className="text-xs text-green-600">
              Completed at {new Date(enrichmentRun.completedAt).toLocaleString()}
            </p>
          )}
        </div>
      </AlertDescription>
    </Alert>
  );
}
