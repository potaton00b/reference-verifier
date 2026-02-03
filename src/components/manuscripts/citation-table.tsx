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
import { Trash2, ChevronDown, ChevronRight } from 'lucide-react';
import { deleteCitation } from '@/app/manuscripts/[id]/actions';
import { useRouter } from 'next/navigation';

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
              <TableHead className="w-[150px]">Citation</TableHead>
              <TableHead>Claim Snippet</TableHead>
              <TableHead className="w-[200px]">Linked To</TableHead>
              <TableHead className="w-[100px]">Location</TableHead>
              <TableHead className="w-[100px] text-right">Actions</TableHead>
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
                      <div className="space-y-1">
                        {citation.citationLinks.map((link, idx) => (
                          <div key={idx} className="text-sm">
                            <Badge variant="secondary" className="mr-1 bg-green-100 text-green-800">
                              Linked
                            </Badge>
                            <span className="text-xs text-muted-foreground truncate block max-w-[180px]">
                              {link.referenceEntry.title || link.referenceEntry.authors || 'Untitled'}
                            </span>
                            {link.confidence && link.confidence < 1.0 && (
                              <span className="text-xs text-muted-foreground">
                                ({Math.round(link.confidence * 100)}% confidence)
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
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDelete(citation.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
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
  );
}
