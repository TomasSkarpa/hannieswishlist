import { NextRequest, NextResponse } from 'next/server';
import { createSession, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '@/lib/session';

export async function POST(request: NextRequest) {
  try {
    const { username, password } = await request.json();

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Username and password are required' },
        { status: 400 }
      );
    }

    // Get credentials from server-side environment variables (not NEXT_PUBLIC_)
    const { AUTH_USERNAME, AUTH_PASSWORD } = process.env;
    const token = createSession();
    if (!token) {
      console.error('AUTH_USERNAME and AUTH_PASSWORD must be set');
      return NextResponse.json({ error: 'Sign-in is not configured' }, { status: 500 });
    }

    if (username === AUTH_USERNAME && password === AUTH_PASSWORD) {
      const response = NextResponse.json({ success: true });
      
      // Set HTTP-only cookie (secure, not accessible via JavaScript)
      response.cookies.set(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: SESSION_MAX_AGE_SECONDS,
      });

      return response;
    }

    return NextResponse.json(
      { error: 'Invalid username or password' },
      { status: 401 }
    );
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json(
      { error: 'Failed to authenticate' },
      { status: 500 }
    );
  }
}
