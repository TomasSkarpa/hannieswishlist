import { NextRequest, NextResponse } from 'next/server';
import { clearLoginFailures, isLoginBlocked, recordLoginFailure } from '@/lib/login-limit';
import { createSession, isCorrectLogin, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '@/lib/session';

export async function POST(request: NextRequest) {
  // The proxy in front of the app appends the real address as the last one.
  const client = request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'unknown';
  if (isLoginBlocked(client)) {
    return NextResponse.json(
      { error: 'Too many attempts, please try again in 15 minutes' },
      { status: 429 }
    );
  }

  try {
    const { username, password } = await request.json();

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Username and password are required' },
        { status: 400 }
      );
    }

    // Get credentials from server-side environment variables (not NEXT_PUBLIC_)
    const token = createSession();
    if (!token) {
      console.error('AUTH_USERNAME, AUTH_PASSWORD and SESSION_SECRET must be set');
      return NextResponse.json({ error: 'Sign-in is not configured' }, { status: 500 });
    }

    if (isCorrectLogin(username, password)) {
      clearLoginFailures(client);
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

    recordLoginFailure(client);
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
