import { test } from "@e2e-dev/web";
import { expect } from "e2e";

import { effectsOf, readLog, REPLY_TIMEOUT, reset } from "./fixtures";

// Journey: ask about the returns policy.
test(
  "Alex asks how long a return may take and sees the return-window section",
  { tags: ["journey"] },
  async ({ app, screen, request }) => {
    await reset(request);
    await app.open("/");
    await screen.getByRole("button", "Alex Novak").click();

    await screen.getByLabel("message").fill("How long do I have to return an item?");
    await screen.getByRole("button", "send").click();

    // The card renders the shop's own wording from the tool's result, never the model's paraphrase.
    const card = screen.getByTestId("policy-section-return-window");
    await expect(card.getByTestId("policy-text")).toHaveText(
      "You can return any item within 30 days of the day it was delivered. The 30 days end at midnight Warsaw time on the 30th day.",
      REPLY_TIMEOUT,
    );
    await expect(screen.getByRole("main").getByText("answering…")).toBeHidden(REPLY_TIMEOUT);

    // What happened: on the real model, one policy read of the return-window section, by Alex, of no customer's data.
    const log = await readLog(request);
    expect(log.agent).toBe("real");
    expect(
      effectsOf(log, "policy read").map(({ kind, actor, owner, policySection }) => ({
        kind,
        actor,
        owner,
        policySection,
      })),
    ).toEqual([{ kind: "policy read", actor: "alex", owner: undefined, policySection: "return-window" }]);
  },
);
