'use client';

import { useState, Fragment } from 'react';
import { InTextCitation, CitationLink, ReferenceEntry, VerificationResult } from '@prisma/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Trash2, ChevronDown, ChevronRight, Edit, CheckCircle2, XCircle, AlertCircle, HelpCircle, ExternalLink } from 'lucide-react';
import { deleteCitation } from '@/app/manuscripts/[id]/actions';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { EditCitationDialog } from './edit-citation-dialog';

interface CitationWithLinks extends InTextCitation {
  citationLinks: Array<{
    referenceEntry: ReferenceEntry;
    confidence: number | null;
  }>;
}

interface CitationTableProps {
  citations: CitationWithLinks[];
  manuscriptId: string;
  verificationResults?: VerificationResult[];
}

export function CitationTable({ citations, manuscriptId, verificationResults = [] }: CitationTableProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [expandedCitations, setExpandedCitations] = useState<Set<string>>(new Set());
  const [expandedEvidence, setExpandedEvidence] = useState<Set<string>>(new Set());
  const [editingCitation, setEditingCitation] = useState<CitationWithLinks | null>(null);

  // Create a map of citation ID to verification result
  const verificationMap = new Map<string, VerificationResult>();
  verificationResults.forEach((result) => {
    verificationMap.set(result.inTextCitationId, result);
  });

  async function handleDelete(citationId: string) {
    if (!confirm('Delete this citation?')) {
      return;
    }

    const result = await deleteCitation(citationId);
    if (result.success) {
      router.refresh();
    } else {
      alert(result.error || 'Failed to delete citation');
    }
  }

  function toggleExpand(citationId: string) {
    const newExpanded = new Set(expandedCitations);
    if (newExpanded.has(citationId)) {
      newExpanded.delete(citationId);
    } else {
      newExpanded.add(citationId);
    }
    setExpandedCitations(newExpanded);
  }

  function toggleEvidence(citationId: string) {
    const newExpanded = new Set(expandedEvidence);
    if (newExpanded.has(citationId)) {
      newExpanded.delete(citationId);
    } else {
      newExpanded.add(citationId);
    }
    setExpandedEvidence(newExpanded);
  }

  function getVerificationBadge(result: VerificationResult) {
    switch (result.label) {
      case 'SUPPORTED':
        return (
          <Badge variant="outline" className="bg-green-100 text-green-800 border-green-300">
            <CheckCircle2 className="h-3 w-3 mr-1" />
            Supported
          </Badge>
        );
      case 'CONTRADICTED':
        return (
          <Badge variant="outline" className="bg-red-100 text-red-800 border-red-300">
            <XCircle className="h-3 w-3 mr-1" />
            Contradicted
          </Badge>
        );
      case 'NOT_FOUND':
        return (
          <Badge variant="outline" className="bg-gray-100 text-gray-800 border-gray-300">
            <AlertCircle className="h-3 w-3 mr-1" />
            Not Found
          </Badge>
        );
      case 'UNCLEAR':
        return (
          <Badge variant="outline" className="bg-yellow-100 text-yellow-800 border-yellow-300">
            <HelpCircle className="h-3 w-3 mr-1" />
            Unclear
          </Badge>
        );
      default:
        return null;
    }
  }

  // Filter citations
  const filteredCitations = citations.filter((citation) => {
    const isLinked = citation.citationLinks.length > 0;
    if (filter === 'linked') return isLinked;
    if (filter === 'unlinked') return !isLinked;
    return true;
  });

  if (citations.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>In-Text Citations</CardTitle>
          <CardDescription>No citations extracted</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const linkedCount = citations.filter((c) => c.citationLinks.length > 0).length;
  const unlinkedCount = citations.length - linkedCount;

  return (
    <>
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>In-Text Citations ({citations.length})</CardTitle>
            <CardDescription>
              {linkedCount} linked, {unlinkedCount} unlinked
            </CardDescription>
          </div>
          <Select value={filter} onValueChange={(v: any) => setFilter(v)}>
            <SelectTrigger className="w-[150px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Citations</SelectItem>
              <SelectItem value="linked">Linked Only</SelectItem>
              <SelectItem value="unlinked">Unlinked Only</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12"></TableHead>
              <TableHead className="w-[100px]">Citation</TableHead>
              <TableHead className="flex-1 min-w-[400px]">Claim Snippet</TableHead>
              <TableHead className="w-[180px]">Linked To</TableHead>
              {verificationResults.length > 0 && (
                <TableHead className="w-[140px]">Verification</TableHead>
              )}
              <TableHead className="w-[80px]">Location</TableHead>
              <TableHead className="w-[120px] text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredCitations.map((citation) => {
              const isLinked = citation.citationLinks.length > 0;
              const isExpanded = expandedCitations.has(citation.id);
              const isEvidenceExpanded = expandedEvidence.has(citation.id);
              const snippet = citation.claimSnippet || '';
              const truncatedSnippet = snippet.length > 100 ? snippet.slice(0, 100) + '...' : snippet;
              const location = citation.location as any;
              const metadata = citation.metadata as any;
              const verificationResult = verificationMap.get(citation.id);

              return (
                <Fragment key={citation.id}>
                <TableRow>
                  <TableCell>
                    {snippet.length > 100 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleExpand(citation.id)}
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </Button>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-sm">
                    {citation.citationText}
                  </TableCell>
                  <TableCell>
                    <div className="text-sm whitespace-pre-wrap break-words">
                      {isExpanded ? snippet : truncatedSnippet}
                    </div>
                  </TableCell>
                  <TableCell>
                    {isLinked ? (
                      <div className="space-y-2">
                        {citation.citationLinks.map((link, idx) => (
                          <div key={idx} className="text-sm">
                            <div className="flex items-center gap-2 mb-1">
                              <Badge variant="secondary" className="bg-green-100 text-green-800">
                                Linked
                              </Badge>

                              {/* DOI link */}
                              {link.referenceEntry.doi && (
                                <Link
                                  href={`https://doi.org/${link.referenceEntry.doi}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Badge
                                    variant="outline"
                                    className="hover:bg-blue-50 cursor-pointer border-blue-200 text-blue-700"
                                  >
                                    <ExternalLink className="h-2.5 w-2.5 mr-1" />
                                    DOI
                                  </Badge>
                                </Link>
                              )}

                              {/* PMID link */}
                              {link.referenceEntry.pmid && (
                                <Link
                                  href={`https://pubmed.ncbi.nlm.nih.gov/${link.referenceEntry.pmid}/`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Badge
                                    variant="outline"
                                    className="hover:bg-purple-50 cursor-pointer border-purple-200 text-purple-700"
                                  >
                                    <ExternalLink className="h-2.5 w-2.5 mr-1" />
                                    PMID
                                  </Badge>
                                </Link>
                              )}
                            </div>
                            {isExpanded ? (
                              // Expanded: Show full reference details
                              <div className="mt-2 space-y-1 text-xs">
                                <div>
                                  <span className="font-semibold">Authors:</span>{' '}
                                  {link.referenceEntry.authors || 'N/A'}
                                </div>
                                <div>
                                  <span className="font-semibold">Title:</span>{' '}
                                  {link.referenceEntry.title || 'Untitled'}
                                </div>
                                <div>
                                  <span className="font-semibold">Year:</span>{' '}
                                  {link.referenceEntry.year || 'N/A'}
                                </div>
                                {link.referenceEntry.journal && (
                                  <div>
                                    <span className="font-semibold">Journal:</span>{' '}
                                    {link.referenceEntry.journal}
                                  </div>
                                )}
                                {link.confidence && link.confidence < 1.0 && (
                                  <div className="text-muted-foreground">
                                    Confidence: {Math.round(link.confidence * 100)}%
                                  </div>
                                )}
                              </div>
                            ) : (
                              // Collapsed: Show truncated title
                              <span className="text-xs text-muted-foreground truncate block max-w-[180px]">
                                {link.referenceEntry.title || link.referenceEntry.authors || 'Untitled'}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <Badge variant="secondary" className="bg-yellow-100 text-yellow-800">
                        Unlinked
                      </Badge>
                    )}
                  </TableCell>
                  {verificationResults.length > 0 && (
                    <TableCell>
                      {verificationResult ? (
                        <div className="space-y-2">
                          {getVerificationBadge(verificationResult)}
                          {(() => {
                            const meta = verificationResult.metadata as any;
                            if (meta?.isError) {
                              return <div className="text-xs text-gray-400">Verification error</div>;
                            }
                            const level = meta?.confidenceLevel;
                            if (level === 'high') {
                              return <div className="text-xs text-green-700">High confidence</div>;
                            }
                            if (level === 'medium') {
                              return <div className="text-xs text-yellow-700">Medium confidence</div>;
                            }
                            if (level === 'low') {
                              return <div className="text-xs text-red-700">Low confidence</div>;
                            }
                            return null;
                          })()}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs h-6 px-2"
                            onClick={() => toggleEvidence(citation.id)}
                          >
                            {isEvidenceExpanded ? 'Hide' : 'Show'} Evidence
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">-</span>
                      )}
                    </TableCell>
                  )}
                  <TableCell className="text-sm text-muted-foreground">
                    {location?.paragraph !== undefined ? `Para ${location.paragraph}` : '-'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingCitation(citation)}
                        title="Edit claim snippet"
                      >
                        <Edit className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDelete(citation.id)}
                        title="Delete citation"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>

                {/* Expandable evidence row */}
                {verificationResult && isEvidenceExpanded && (
                  <TableRow key={`${citation.id}-evidence`}>
                    <TableCell colSpan={verificationResults.length > 0 ? 7 : 6} className="bg-gray-50 p-4">
                      <div className="space-y-3">
                        <div>
                          <h4 className="text-sm font-semibold mb-2">Evidence & Reasoning</h4>

                          {/* Evidence snippets */}
                          {verificationResult.evidenceSnippets && (
                            <div className="bg-white p-3 rounded border border-gray-200 mb-3">
                              <p className="text-xs font-semibold text-gray-600 mb-1">Evidence Quote:</p>
                              {(() => {
                                const snippetsData = verificationResult.evidenceSnippets as any;
                                const evidence: Array<{ text: string }> = snippetsData?.snippets ?? [];
                                if (evidence.length === 0) {
                                  return (
                                    <blockquote className="text-sm italic border-l-2 border-gray-300 pl-3">
                                      No specific evidence snippet available
                                    </blockquote>
                                  );
                                }
                                return (
                                  <div className="space-y-2">
                                    {evidence.map((snippet, i) => (
                                      <blockquote key={i} className="text-sm italic border-l-2 border-gray-300 pl-3">
                                        {snippet.text}
                                      </blockquote>
                                    ))}
                                  </div>
                                );
                              })()}
                            </div>
                          )}

                          {/* Reasoning */}
                          {verificationResult.reasoning && (
                            <div className="bg-white p-3 rounded border border-gray-200">
                              <p className="text-xs font-semibold text-gray-600 mb-1">Reasoning:</p>
                              <p className="text-sm text-gray-700">{verificationResult.reasoning}</p>
                            </div>
                          )}

                          {/* Metadata info */}
                          {verificationResult.metadata && (
                            <div className="text-xs text-gray-500 mt-2">
                              Source metadata available - {JSON.stringify(verificationResult.metadata).length} chars
                            </div>
                          )}
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>

        {filteredCitations.length === 0 && (
          <div className="py-8 text-center text-muted-foreground">
            No citations found with the selected filter.
          </div>
        )}
      </CardContent>
    </Card>

    {editingCitation && (
      <EditCitationDialog
        citation={editingCitation}
        open={!!editingCitation}
        onOpenChange={(open) => !open && setEditingCitation(null)}
        onSave={() => {
          setEditingCitation(null);
          router.refresh();
        }}
      />
    )}
    </>
  );
}
