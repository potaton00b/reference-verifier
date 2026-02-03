'use client';

import { useState } from 'react';
import { InTextCitation } from '@prisma/client';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { updateCitation } from '@/app/manuscripts/[id]/actions';

interface EditCitationDialogProps {
  citation: InTextCitation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: () => void;
}

export function EditCitationDialog({
  citation,
  open,
  onOpenChange,
  onSave,
}: EditCitationDialogProps) {
  const [claimSnippet, setClaimSnippet] = useState(citation.claimSnippet || '');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      const result = await updateCitation(citation.id, {
        claimSnippet,
      });

      if (result.success) {
        onSave();
        onOpenChange(false);
      } else {
        alert(result.error || 'Failed to update citation');
      }
    } catch (error) {
      console.error('Error updating citation:', error);
      alert('Failed to update citation');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Citation Claim</DialogTitle>
          <DialogDescription>
            Edit the claim snippet for citation: <strong>{citation.citationText}</strong>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="claimSnippet">Claim Snippet</Label>
            <Textarea
              id="claimSnippet"
              value={claimSnippet}
              onChange={(e) => setClaimSnippet(e.target.value)}
              placeholder="Enter the 1-2 sentence claim around this citation..."
              rows={6}
              className="resize-none"
            />
            <p className="text-sm text-muted-foreground">
              This should be 1-2 sentences that describe the claim being made with this citation.
            </p>
          </div>

          <div className="text-sm text-muted-foreground bg-muted p-3 rounded-md">
            <p className="font-semibold mb-1">Citation Information (read-only):</p>
            <p>Citation Text: {citation.citationText}</p>
            <p>Type: {(citation.metadata as any)?.patternMatched || 'unknown'}</p>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
