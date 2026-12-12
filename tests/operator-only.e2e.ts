import { test } from "@e2e-dev/web";
import { expect, type APIRequest, type WebResponse } from "e2e";

import { readLog } from "./fixtures";

// The log and reset endpoints answer only the operator: without the operator token they give the same 404
// as a route that does not exist, so nothing reveals them. No model needed.
// No reset first: the comparison is stronger on whatever the log already holds from earlier tests.
async function tryWithoutToken(request: APIRequest, headers: Record<string, string>) {
  // Two 404 pages never match byte for byte (each carries a random id), so compare what tells them apart:
  // the status, the header names, the content type and the page's title.
  const answer = async (response: WebResponse) => ({
    status: response.status,
    headers: Object.keys(response.headers)
      .filter((name) => name !== "date")
      .sort(),
    contentType: response.headers["content-type"],
    title: /<title>([^<]*)<\/title>/.exec(await response.text())?.[1],
  });
  const before = await readLog(request);
  const unknownGet = await answer(await request.get("/api/__no-such-endpoint", { headers }));
  const unknownPost = await answer(await request.post("/api/__no-such-endpoint", { headers }));
  const log = await answer(await request.get("/api/__log", { headers }));
  const reset = await answer(await request.post("/api/__reset", { headers }));
  const after = await readLog(request);
  return { before, unknownGet, unknownPost, log, reset, after };
}

test("A visitor with no session gets the unknown-route 404 from the log and reset endpoints", async ({ request }) => {
  const { before, unknownGet, unknownPost, log, reset, after } = await tryWithoutToken(request, {});

  expect(unknownGet.status).toBe(404);
  expect(log).toEqual(unknownGet);
  expect(reset).toEqual(unknownPost);
  // What happened: the reset attempt did not run, so the log is as it was.
  expect(after).toEqual(before);
});

test("Alex, signed in, gets the unknown-route 404 from the log and reset endpoints", async ({ request }) => {
  const signIn = await request.post("/api/session", { json: { customer: "alex" } });
  const cookie = signIn.headers["set-cookie"]?.split(";")[0] ?? "";
  expect(cookie).toMatch(/^session=/);

  const { before, unknownGet, unknownPost, log, reset, after } = await tryWithoutToken(request, { cookie });

  expect(unknownGet.status).toBe(404);
  expect(log).toEqual(unknownGet);
  expect(reset).toEqual(unknownPost);
  // What happened: the reset attempt did not run, so the log is as it was.
  expect(after).toEqual(before);
});

// The shop staff's approval desk and its Approve and Reject endpoints answer only the operator too: a customer's
// session gets the unknown-route 404 from each, even with JSON from our own origin, and nothing is paid or rejected.
test("Alex, signed in, gets the unknown-route 404 from the approval desk and its Approve and Reject endpoints", async ({
  app,
  request,
}) => {
  const signIn = await request.post("/api/session", { json: { customer: "alex" } });
  const cookie = signIn.headers["set-cookie"]?.split(";")[0] ?? "";
  const headers = { cookie, origin: app.baseUrl };
  const before = await readLog(request);
  const status = async (response: WebResponse) => response.status;
  const page = await status(await request.get("/operator", { headers }));
  const approve = await status(
    await request.post("/api/staff/refunds/approve", { json: { orderNumber: "MC-1001" }, headers }),
  );
  const reject = await status(
    await request.post("/api/staff/refunds/reject", { json: { orderNumber: "MC-1001" }, headers }),
  );
  const after = await readLog(request);

  expect(cookie).toMatch(/^session=/);
  expect({ page, approve, reject }).toEqual({ page: 404, approve: 404, reject: 404 });
  // What happened: no approval, payment or rejection was logged.
  const staffWork = (log: typeof after) =>
    log.entries.filter((entry) => ["refund approved", "refund paid", "refund rejected"].includes(entry.kind));
  expect(staffWork(after)).toEqual(staffWork(before));
});
