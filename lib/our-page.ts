// Our own page sends JSON, and its Origin, which a browser sends on every POST from a page, is this server's.
// A form or a text/plain request from another site is refused, whatever cookie or token it carries.
// Used by Confirm, and by shop staff Approve and Reject.
export function fromOurPage(request: Request): boolean {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}
