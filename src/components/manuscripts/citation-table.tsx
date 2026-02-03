'use client';

import { useState } from 'react';
import { InTextCitation, CitationLink, ReferenceEntry } from '@prisma/client';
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
import { Trash2, ChevronDown, ChevronRight, Edit } from 'lucide-react';
import { deleteCitation } from '@/app/manuscripts/[id]/actions';
import { useRouter } from 'next/navigation';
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
}

export function CitationTable({ citations, manuscriptId }: CitationTableProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [expandedCitations, setExpandedCitations] = useState<Set<string>>(new Set());
  const [editingCitation, setEditingCitation] = useState<CitationWithLinks | null>(null);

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
              <TableHead className="w-[80px]">Location</TableHead>
              <TableHead className="w-[120px] text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredCitations.map((citation) => {
              const isLinked = citation.citationLinks.length > 0;
              const isExpanded = expandedCitations.has(citation.id);
              const snippet = citation.claimSnippet || '';
              const truncatedSnippet = snippet.length > 100 ? snippet.slice(0, 100) + '...' : snippet;
              const location = citation.location as any;
              const metadata = citation.metadata as any;

              return (
                <TableRow key={citation.id}>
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
                            <Badge variant="secondary" className="mr-1 bg-green-100 text-green-800">
                              Linked
                            </Badge>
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
