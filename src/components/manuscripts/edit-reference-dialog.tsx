'use client';

import { useState } from 'react';
import { ReferenceEntry } from '@prisma/client';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { updateReference } from '@/app/manuscripts/[id]/actions';

interface EditReferenceDialogProps {
  reference: ReferenceEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: () => void;
}

export function EditReferenceDialog({
  reference,
  open,
  onOpenChange,
  onSave,
}: EditReferenceDialogProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({
    authors: reference.authors || '',
    title: reference.title || '',
    journal: reference.journal || '',
    year: reference.year || '',
    volume: reference.volume || '',
    issue: reference.issue || '',
    pages: reference.pages || '',
    doi: reference.doi || '',
    pmid: reference.pmid || '',
    url: reference.url || '',
  });

  async function handleSave() {
    setIsSaving(true);

    const result = await updateReference(reference.id, {
      authors: formData.authors || null,
      title: formData.title || null,
      journal: formData.journal || null,
      year: formData.year ? parseInt(String(formData.year)) : null,
      volume: formData.volume || null,
      issue: formData.issue || null,
      pages: formData.pages || null,
      doi: formData.doi || null,
      pmid: formData.pmid || null,
      url: formData.url || null,
    });

    setIsSaving(false);

    if (result.success) {
      onSave();
    } else {
      alert(result.error || 'Failed to update reference');
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Reference</DialogTitle>
          <DialogDescription>
            Update the reference details below.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="authors">Authors</Label>
            <Textarea
              id="authors"
              value={formData.authors}
              onChange={(e) => setFormData({ ...formData, authors: e.target.value })}
              placeholder="Author names"
              rows={2}
            />
          </div>

          <div>
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="Article title"
            />
          </div>

          <div>
            <Label htmlFor="journal">Journal</Label>
            <Input
              id="journal"
              value={formData.journal}
              onChange={(e) => setFormData({ ...formData, journal: e.target.value })}
              placeholder="Journal name"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="year">Year</Label>
              <Input
                id="year"
                type="number"
                value={formData.year}
                onChange={(e) => setFormData({ ...formData, year: e.target.value })}
                placeholder="2024"
              />
            </div>

            <div>
              <Label htmlFor="volume">Volume</Label>
              <Input
                id="volume"
                value={formData.volume}
                onChange={(e) => setFormData({ ...formData, volume: e.target.value })}
                placeholder="Volume"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="issue">Issue</Label>
              <Input
                id="issue"
                value={formData.issue}
                onChange={(e) => setFormData({ ...formData, issue: e.target.value })}
                placeholder="Issue"
              />
            </div>

            <div>
              <Label htmlFor="pages">Pages</Label>
              <Input
                id="pages"
                value={formData.pages}
                onChange={(e) => setFormData({ ...formData, pages: e.target.value })}
                placeholder="1-10"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="doi">DOI</Label>
            <Input
              id="doi"
              value={formData.doi}
              onChange={(e) => setFormData({ ...formData, doi: e.target.value })}
              placeholder="10.1234/example"
            />
          </div>

          <div>
            <Label htmlFor="pmid">PMID</Label>
            <Input
              id="pmid"
              value={formData.pmid}
              onChange={(e) => setFormData({ ...formData, pmid: e.target.value })}
              placeholder="12345678"
            />
          </div>

          <div>
            <Label htmlFor="url">URL</Label>
            <Input
              id="url"
              value={formData.url}
              onChange={(e) => setFormData({ ...formData, url: e.target.value })}
              placeholder="https://example.com"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
