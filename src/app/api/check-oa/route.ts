import { NextRequest, NextResponse } from 'next/server';
import { getOpenAccessStatus } from '@/lib/api/unpaywall-client';

export async function GET(request: NextRequest) {
  const doi = request.nextUrl.searchParams.get('doi');

  if (!doi) {
    return NextResponse.json({ error: 'DOI required' }, { status: 400 });
  }

  const oaStatus = await getOpenAccessStatus(doi);

  if (!oaStatus) {
    return NextResponse.json({ error: 'Could not determine OA status' }, { status: 404 });
  }

  return NextResponse.json(oaStatus);
}
