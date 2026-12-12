// Our own page sends JSON, and its Origin, which a browser sends on every POST from a page, is this server's.
// A form or a text/plain request from another site is refused, whatever cookie or token it carries.
// Used by Confirm, and by shop staff Approve and Reject.
export function fromOurPage(request: Request): boolean {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return isThisServer(new URL(origin), request.headers.get("host"));
  } catch {
    return false;
  }
}

// The names of this machine's loopback address. Only this server listens on its own port there.
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Served bound to 127.0.0.1 (`npm run demo`), Next.js turns proxy.ts's rewrite of Approve and Reject into a request to
// localhost on the same port, so the handler sees the host as localhost while the desk's Origin says 127.0.0.1.
// So a loopback Origin counts as ours when the host is loopback too and the port is the very same.
function isThisServer(origin: URL, host: string | null): boolean {
  if (host === null) return false;
  if (origin.host === host) return true;
  const ours = new URL(`http://${host}`);
  return (
    LOOPBACK.has(origin.hostname) && LOOPBACK.has(ours.hostname) && origin.port !== "" && origin.port === ours.port
  );
}
