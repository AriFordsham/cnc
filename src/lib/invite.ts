const KEY = 'cnc-invite';

export function captureInviteFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get('invite') ?? params.get('code');
    if (invite) {
      sessionStorage.setItem(KEY, invite);
      // Remove from address bar so the link isn't bookmarked/shared onward.
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      url.searchParams.delete('code');
      window.history.replaceState(null, '', url.toString());
      return invite;
    }
  } catch { /* non-browser */ }
  return getStoredInvite();
}

export function getStoredInvite(): string | null {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}

export function clearStoredInvite() {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function buildInviteLink(code: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?invite=${encodeURIComponent(code)}`;
}

export function getRedirectTo(): string {
  return `${window.location.origin}${window.location.pathname}`;
}
