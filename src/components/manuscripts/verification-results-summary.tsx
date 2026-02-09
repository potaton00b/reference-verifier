'use client';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { CheckCircle2, XCircle, AlertCircle, HelpCircle, FlaskConical } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

interface VerificationResultsSummaryProps {
  statistics: {
    total: number;
    supported: number;
    contradicted: number;
    notFound: number;
    unclear: number;
  };
}

export function VerificationResultsSummary({ statistics }: VerificationResultsSummaryProps) {
  if (!statistics || statistics.total === 0) {
    return null;
  }

  const supportedPercent = Math.round((statistics.supported / statistics.total) * 100);
  const contradictedPercent = Math.round((statistics.contradicted / statistics.total) * 100);

  return (
    <Alert className="mb-8 border-green-500 bg-green-50">
      <CheckCircle2 className="h-4 w-4 text-green-600" />
      <AlertTitle className="text-green-800 flex items-center gap-2">
        <FlaskConical className="h-4 w-4" />
        Verification Complete
      </AlertTitle>
      <AlertDescription className="text-green-700">
        <div className="space-y-4">
          <p>
            Successfully verified {statistics.total} citation{statistics.total !== 1 ? 's' : ''}{' '}
            in your manuscript.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {/* Supported */}
            <div className="flex items-center gap-2 bg-white rounded-lg p-3 border border-green-200">
              <div className="flex-shrink-0">
                <CheckCircle2 className="h-5 w-5 text-green-600" />
              </div>
              <div className="flex-1">
                <div className="text-2xl font-bold text-green-800">{statistics.supported}</div>
                <div className="text-xs text-green-600">Supported</div>
              </div>
              <Badge variant="outline" className="text-xs bg-green-100 text-green-700 border-green-300">
                {supportedPercent}%
              </Badge>
            </div>

            {/* Contradicted */}
            <div className="flex items-center gap-2 bg-white rounded-lg p-3 border border-red-200">
              <div className="flex-shrink-0">
                <XCircle className="h-5 w-5 text-red-600" />
              </div>
              <div className="flex-1">
                <div className="text-2xl font-bold text-red-800">{statistics.contradicted}</div>
                <div className="text-xs text-red-600">Contradicted</div>
              </div>
              <Badge variant="outline" className="text-xs bg-red-100 text-red-700 border-red-300">
                {contradictedPercent}%
              </Badge>
            </div>

            {/* Not Found */}
            <div className="flex items-center gap-2 bg-white rounded-lg p-3 border border-gray-200">
              <div className="flex-shrink-0">
                <AlertCircle className="h-5 w-5 text-gray-600" />
              </div>
              <div className="flex-1">
                <div className="text-2xl font-bold text-gray-800">{statistics.notFound}</div>
                <div className="text-xs text-gray-600">Not Found</div>
              </div>
            </div>

            {/* Unclear */}
            <div className="flex items-center gap-2 bg-white rounded-lg p-3 border border-yellow-200">
              <div className="flex-shrink-0">
                <HelpCircle className="h-5 w-5 text-yellow-600" />
              </div>
              <div className="flex-1">
                <div className="text-2xl font-bold text-yellow-800">{statistics.unclear}</div>
                <div className="text-xs text-yellow-600">Unclear</div>
              </div>
            </div>
          </div>

          <p className="text-sm text-green-600">
            View detailed verification results in the citation table below.
          </p>
        </div>
      </AlertDescription>
    </Alert>
  );
}
