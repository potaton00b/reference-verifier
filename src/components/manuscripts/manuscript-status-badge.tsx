import { ParseStatus } from '@prisma/client';
import { Badge } from '@/components/ui/badge';
import { Loader2 } from 'lucide-react';

interface ManuscriptStatusBadgeProps {
  status: ParseStatus;
}

export function ManuscriptStatusBadge({ status }: ManuscriptStatusBadgeProps) {
  switch (status) {
    case 'PENDING':
      return (
        <Badge variant="secondary" className="bg-gray-100 text-gray-800">
          Pending
        </Badge>
      );
    case 'PARSING':
      return (
        <Badge variant="secondary" className="bg-blue-100 text-blue-800">
          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
          Parsing...
        </Badge>
      );
    case 'COMPLETED':
      return (
        <Badge variant="secondary" className="bg-green-100 text-green-800">
          Completed
        </Badge>
      );
    case 'FAILED':
      return (
        <Badge variant="secondary" className="bg-red-100 text-red-800">
          Failed
        </Badge>
      );
    case 'PARTIAL':
      return (
        <Badge variant="secondary" className="bg-yellow-100 text-yellow-800">
          Partial
        </Badge>
      );
    default:
      return null;
  }
}
