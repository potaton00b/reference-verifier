'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { createManuscript } from '@/app/projects/[id]/actions';
import { AlertCircle, Upload } from 'lucide-react';

interface ManuscriptFormProps {
  projectId: string;
}

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" disabled={pending}>
      {pending ? (
        <>
          <Upload className="mr-2 h-4 w-4 animate-pulse" />
          Creating & Parsing...
        </>
      ) : (
        <>
          <Upload className="mr-2 h-4 w-4" />
          Create Manuscript
        </>
      )}
    </Button>
  );
}

export function ManuscriptForm({ projectId }: ManuscriptFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);

  async function handleSubmit(formData: FormData) {
    setError(null);
    setLimitReached(false);

    const result = await createManuscript(formData);

    if (!result.success) {
      setError(result.error || 'Failed to create manuscript');
      setLimitReached(result.limitReached || false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add New Manuscript</CardTitle>
        <CardDescription>
          Paste your manuscript text below. The system will automatically extract references and citations.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error && (
          <Alert variant="destructive" className="mb-4">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {error}
              {limitReached && (
                <div className="mt-2">
                  <Button variant="outline" size="sm" asChild>
                    <a href="/billing">Upgrade to PRO</a>
                  </Button>
                </div>
              )}
            </AlertDescription>
          </Alert>
        )}

        <form action={handleSubmit}>
          <input type="hidden" name="projectId" value={projectId} />

          <div className="space-y-4">
            <div>
              <Label htmlFor="title">Manuscript Title</Label>
              <Input
                id="title"
                name="title"
                placeholder="Enter manuscript title"
                required
                maxLength={200}
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="rawText">Manuscript Text</Label>
              <Textarea
                id="rawText"
                name="rawText"
                placeholder="Paste your manuscript text here (including references section)..."
                required
                minLength={100}
                rows={20}
                className="mt-1 font-mono text-sm"
              />
              <p className="mt-1 text-sm text-muted-foreground">
                Minimum 100 characters required. Include the full text with references section.
              </p>
            </div>

            <SubmitButton />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
