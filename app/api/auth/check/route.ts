import { NextRequest, NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/session';

export async function GET(request: NextRequest) {
  return NextResponse.json(
    { authenticated: isSignedIn(request) },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
