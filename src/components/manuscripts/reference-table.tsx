'use client';

import { useState, useEffect } from 'react';
import { ReferenceEntry } from '@prisma/client';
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
import { EditReferenceDialog } from './edit-reference-dialog';
import { Edit, Trash2, ExternalLink, Lock } from 'lucide-react';
import { deleteReference } from '@/app/manuscripts/[id]/actions';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

interface ReferenceTableProps {
  references: ReferenceEntry[];
  manuscriptId: string;
}

function OAStatusBadge({ doi }: { doi: string }) {
  const [oaStatus, setOaStatus] = useState<{ isOA: boolean; version?: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function checkOA() {
      try {
        const response = await fetch(`/api/check-oa?doi=${encodeURIComponent(doi)}`);
        if (response.ok) {
          setOaStatus(await response.json());
        }
      } catch (error) {
        console.error('Error checking OA status:', error);
      } finally {
        setLoading(false);
      }
    }
    checkOA();
  }, [doi]);

  if (loading) {
    return (
      <Badge variant="outline" className="text-xs">
        ...
      </Badge>
    );
  }

  if (!oaStatus) {
    return (
      <Badge variant="outline" className="text-xs text-muted-foreground">
        Unknown
      </Badge>
    );
  }

  if (oaStatus.isOA) {
    return (
      <Badge variant="secondary" className="bg-green-100 text-green-800 text-xs">
        <Lock className="h-2.5 w-2.5 mr-1" style={{ transform: 'rotate(180deg)' }} />
        Open Access
        {oaStatus.version && <span className="ml-1 text-[10px]">({oaStatus.version})</span>}
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200 text-xs">
      <Lock className="h-2.5 w-2.5 mr-1" />
      Paywalled
    </Badge>
  );
}

export function ReferenceTable({ references, manuscriptId }: ReferenceTableProps) {
  const router = useRouter();
  const [editingRef, setEditingRef] = useState<ReferenceEntry | null>(null);

  async function handleDelete(referenceId: string) {
    if (!confirm('Delete this reference? This will also remove any citation links.')) {
      return;
    }

    const result = await deleteReference(referenceId);
    if (result.success) {
      router.refresh();
    } else {
      alert(result.error || 'Failed to delete reference');
    }
  }

  if (references.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>References</CardTitle>
          <CardDescription>No references extracted</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>References ({references.length})</CardTitle>
          <CardDescription>Extracted bibliography entries</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">#</TableHead>
                <TableHead>Authors</TableHead>
                <TableHead>Year</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Journal</TableHead>
                <TableHead>DOI/PMID</TableHead>
                <TableHead>Open Access</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {references.map((ref, index) => {
                const metadata = ref.metadata as any;
                const confidence = metadata?.parsingConfidence;
                const missingFields = metadata?.fieldsMissing || [];
                // Use original reference number from metadata if available (V3 parser)
                // Otherwise fallback to sequential numbering
                const displayNumber = metadata?.referenceNumber ?? (index + 1);

                return (
                  <TableRow
                    key={ref.id}
                    className={confidence === 'low' ? 'bg-yellow-50' : ''}
                  >
                    <TableCell className="font-medium">{displayNumber}</TableCell>
                    <TableCell className="max-w-[200px] truncate">
                      {ref.authors || (
                        <span className="text-muted-foreground italic">No authors</span>
                      )}
                    </TableCell>
                    <TableCell>{ref.year || '-'}</TableCell>
                    <TableCell className="max-w-[300px] truncate">
                      {ref.title || (
                        <span className="text-muted-foreground italic">No title</span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[150px] truncate">
                      {ref.journal || '-'}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {ref.doi ? (
                          <Link
                            href={`https://doi.org/${ref.doi}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center"
                          >
                            <Badge variant="secondary" className="hover:bg-secondary/80 cursor-pointer">
                              DOI <ExternalLink className="ml-1 h-2.5 w-2.5" />
                            </Badge>
                          </Link>
                        ) : metadata?.enrichment?.doiSearched ? (
                          <Badge variant="outline" className="text-muted-foreground">
                            Not found
                          </Badge>
                        ) : null}

                        {ref.pmid ? (
                          <Link
                            href={`https://pubmed.ncbi.nlm.nih.gov/${ref.pmid}/`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center"
                          >
                            <Badge variant="secondary" className="hover:bg-secondary/80 cursor-pointer">
                              PMID <ExternalLink className="ml-1 h-2.5 w-2.5" />
                            </Badge>
                          </Link>
                        ) : metadata?.enrichment?.pmcidSearched && !ref.pmid ? (
                          <Badge variant="outline" className="text-muted-foreground">
                            Not in PMC
                          </Badge>
                        ) : null}

                        {!ref.doi && !ref.pmid && !metadata?.enrichment?.doiSearched && (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {ref.doi ? (
                        <OAStatusBadge doi={ref.doi} />
                      ) : (
                        <span className="text-muted-foreground text-xs">-</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditingRef(ref)}
                        >
                          <Edit className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDelete(ref.id)}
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
        </CardContent>
      </Card>

      {editingRef && (
        <EditReferenceDialog
          reference={editingRef}
          open={!!editingRef}
          onOpenChange={(open) => !open && setEditingRef(null)}
          onSave={async () => {
            setEditingRef(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
