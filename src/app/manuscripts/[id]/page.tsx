import { notFound } from 'next/navigation';
import Link from 'next/link';
import { formatDistanceToNow } from 'date-fns';
import { getManuscript } from './actions';
import { ManuscriptStatusBadge } from '@/components/manuscripts/manuscript-status-badge';
import { ReferenceTable } from '@/components/manuscripts/reference-table';
import { CitationTable } from '@/components/manuscripts/citation-table';
import { ParsingStatusPoller } from '@/components/manuscripts/parsing-status-poller';
import { EnrichmentStatusPoller } from '@/components/manuscripts/enrichment-status-poller';
import { EnrichmentResults } from '@/components/manuscripts/enrichment-results';
import { VerifyManuscriptButton } from '@/components/manuscripts/verify-manuscript-button';
import { VerifyClaimsButton } from '@/components/manuscripts/verify-claims-button';
import { VerificationStatusPoller } from '@/components/manuscripts/verification-status-poller';
import { VerificationResultsSummary } from '@/components/manuscripts/verification-results-summary';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { ChevronLeft, AlertCircle, AlertTriangle } from 'lucide-react';
import { db } from '@/lib/db';

// Force dynamic rendering to prevent caching issues
export const dynamic = 'force-dynamic';

export default async function ManuscriptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getManuscript(id);

  if (!result.success || !result.manuscript) {
    notFound();
  }

  const { manuscript } = result;
  const metadata = manuscript.metadata as any;
  const enrichmentRun = metadata?.enrichmentRun;

  // Get latest verification run
  const verificationRun = await db.verificationRun.findFirst({
    where: {
      manuscriptId: manuscript.id,
    },
    orderBy: {
      createdAt: 'desc',
    },
    include: {
      verificationResults: true,
    },
  });

  const verificationStatus = verificationRun?.status || null;
  const verificationResults = verificationRun?.verificationResults || [];
  const verificationStatistics = verificationRun?.metadata as any;
  const stats = verificationStatistics?.statistics;

  return (
    <div className="container mx-auto py-8 max-w-7xl">
      <div className="mb-8">
        <Button variant="ghost" asChild className="mb-4">
          <Link href={`/projects/${manuscript.project.id}`}>
            <ChevronLeft className="mr-2 h-4 w-4" />
            Back to {manuscript.project.name}
          </Link>
        </Button>

        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-3xl font-bold">{manuscript.title}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Created {formatDistanceToNow(new Date(manuscript.createdAt), { addSuffix: true })}
              {manuscript.parsedAt && (
                <> • Parsed {formatDistanceToNow(new Date(manuscript.parsedAt), { addSuffix: true })}</>
              )}
            </p>
          </div>
          <ManuscriptStatusBadge status={manuscript.parseStatus} />
        </div>
      </div>

      {/* Parsing Status Poller (auto-refreshes when complete) */}
      <ParsingStatusPoller
        manuscriptId={manuscript.id}
        initialStatus={manuscript.parseStatus}
      />

      {/* Parse Status Messages */}
      {manuscript.parseStatus === 'FAILED' && (
        <Alert variant="destructive" className="mb-8">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Parsing Failed</AlertTitle>
          <AlertDescription>
            {metadata?.errorMessage || 'An error occurred while parsing the manuscript.'}
          </AlertDescription>
        </Alert>
      )}

      {manuscript.parseStatus === 'PARTIAL' && (
        <Alert className="mb-8 border-yellow-500 bg-yellow-50">
          <AlertTriangle className="h-4 w-4 text-yellow-600" />
          <AlertTitle className="text-yellow-800">Partial Results</AlertTitle>
          <AlertDescription className="text-yellow-700">
            {manuscript.references.length === 0 && manuscript.inTextCitations.length > 0 && (
              'No references section detected. Only citations were extracted.'
            )}
            {manuscript.references.length > 0 && manuscript.inTextCitations.length === 0 && (
              'No in-text citations found. Only references were extracted.'
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* Stats Summary */}
      {manuscript.parseStatus === 'COMPLETED' && metadata && (
        <div className="mb-8 grid grid-cols-4 gap-4">
          <div className="rounded-lg border bg-card p-4">
            <div className="text-2xl font-bold">{metadata.referencesCount || 0}</div>
            <div className="text-sm text-muted-foreground">References</div>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <div className="text-2xl font-bold">{metadata.citationsCount || 0}</div>
            <div className="text-sm text-muted-foreground">Citations</div>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <div className="text-2xl font-bold">{metadata.linksCount || 0}</div>
            <div className="text-sm text-muted-foreground">Linked</div>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <div className="text-2xl font-bold">{metadata.unlinkedCount || 0}</div>
            <div className="text-sm text-muted-foreground">Unlinked</div>
          </div>
        </div>
      )}

      {/* Enrichment Status Poller (auto-refreshes when complete) */}
      {enrichmentRun?.status === 'RUNNING' || enrichmentRun?.status === 'PENDING' ? (
        <EnrichmentStatusPoller
          manuscriptId={manuscript.id}
          initialStatus={enrichmentRun.status}
        />
      ) : null}

      {/* Enrichment Results (if completed) */}
      {enrichmentRun?.status === 'COMPLETED' && (
        <EnrichmentResults enrichmentRun={enrichmentRun} />
      )}

      {/* Verify Manuscript Button (Enrichment) */}
      {(manuscript.parseStatus === 'COMPLETED' || manuscript.parseStatus === 'PARTIAL') &&
       enrichmentRun?.status !== 'COMPLETED' && (
        <div className="mb-8">
          <VerifyManuscriptButton
            manuscriptId={manuscript.id}
            parseStatus={manuscript.parseStatus}
            enrichmentStatus={enrichmentRun?.status}
          />
        </div>
      )}

      {/* Verification Status Poller (auto-refreshes when complete) */}
      {(verificationStatus === 'RUNNING' || verificationStatus === 'QUEUED') && (
        <VerificationStatusPoller
          manuscriptId={manuscript.id}
          initialStatus={verificationStatus}
        />
      )}

      {/* Verification Results Summary (if completed) */}
      {verificationStatus === 'SUCCEEDED' && stats && (
        <VerificationResultsSummary statistics={stats} />
      )}

      {/* Verify Claims Button */}
      {(manuscript.parseStatus === 'COMPLETED' || manuscript.parseStatus === 'PARTIAL') &&
       enrichmentRun?.status === 'COMPLETED' && (
        <div className="mb-8">
          <VerifyClaimsButton
            manuscriptId={manuscript.id}
            enrichmentStatus={enrichmentRun?.status}
            verificationStatus={verificationStatus}
          />
        </div>
      )}

      <Separator className="my-8" />

      {/* Tables */}
      <div className="space-y-8">
        <ReferenceTable references={manuscript.references} manuscriptId={manuscript.id} />

        <CitationTable
          citations={manuscript.inTextCitations}
          manuscriptId={manuscript.id}
          verificationResults={verificationResults}
        />
      </div>
    </div>
  );
}
