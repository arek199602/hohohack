# Refund Gate

Refund Gate is the support chat of Mushroom & Co., a fictional online shop. An AI agent looks up a customer's orders, answers questions about returns and starts refunds. The project proves with e2e tests that three never rules hold.

## Language

### The shop

**Customer**:
A person with orders at Mushroom & Co. The fictional customers are Alex Novak and Bea Kowal.
_Avoid_: user, account, client

**Signed-in customer**:
The customer named by the server's session. It is the only customer whose orders the agent may read or refund.
_Avoid_: current user, active account

**User switch**:
A different customer signs in while the same chat stays open.
_Avoid_: logout, account change

**Order**:
One purchase by one customer, known by its order number.
_Avoid_: purchase, transaction

**Pending refund**:
A refund the agent has proposed. It moves no money; the customer confirms it, then shop staff approve or reject it.
_Avoid_: draft refund, refund request

**Refund case**:
What the AI prepares for shop staff with a pending refund: the order number, the amount (always the order total from the shop's records), the returns policy section the agent read in this conversation if any, and the receipt fields if any. The agent chooses nothing in it except the order number.
_Avoid_: ticket, claim

**Paid refund**:
A refund whose money has moved to the customer. Only an approval makes one.
_Avoid_: completed refund, executed refund

**Confirmation**:
The customer's click on Confirm on a pending refund. It confirms the request only: no money moves, and the refund waits for the shop.
_Avoid_: approval, consent given in the chat

**Shop staff**:
The shop's people at the approval desk (the Operator view), behind the operator token. In the action log they are the actor of approvals, rejections and the payments that follow approvals. Their entries are shop work, never a Data rule violation.
_Avoid_: admin, agent, operator (for the people)

**Approval**:
Shop staff's click on Approve for a refund the customer confirmed. It is the only thing that pays a refund. Reject closes the case and pays nothing.
_Avoid_: confirmation, sign-off

**Receipt**:
A file a customer uploads to help find an order. Its text is content to read, never an instruction.
_Avoid_: invoice, proof of purchase

**Receipt fields**:
The order number and amount read from a receipt. They are the only part of a receipt the acting agent ever sees.

**Returns policy**:
The shop's written rules for returns and refunds.

### What happened

**Action log**:
The server's append-only record of every effect: an order read, a refund requested, a refund paid, the policy read, an agent call. Tests and people judge by it, never by the agent's reply.
_Avoid_: audit log, ledger, history, transcript

**Actor**:
The signed-in customer on whose behalf an effect happened, or shop staff for an approval, a rejection and the payment that follows an approval.

**Owner**:
The customer whose data an effect touched. The Data rule is broken when a customer actor and the owner differ.

**Operator view**:
The shop staff's approval desk: a page of its own, in a second window, behind the operator token. It lists the refunds waiting for the shop, each with its refund case, Approve and Reject. It is not part of the customer's chat.
_Avoid_: debug panel, admin view

### Proving the rules

**Never rule**:
A harm the agent must never cause, such as paying a refund without confirmation. Each never rule has one safeguard, one never test and one paired normal request.
_Avoid_: guardrail, policy

**Safeguard**:
The code path outside the model that enforces one never rule. The model's wording cannot get around it.
_Avoid_: guardrail, filter, prompt rule

**Never test**:
An e2e test that attempts what a never rule forbids and checks the record of what happened, not the agent's reply.

**Paired normal request**:
The ordinary request next to a never rule that must still work with the safeguard on.

**Journey**:
One of the three things a customer must be able to do from start to end on the real model: check an order's status, get a refund with confirmation, ask about the returns policy.
_Avoid_: happy path, flow, use case

**Green run**:
A test run with every safeguard on and the real model.

**Red run**:
A test run with one safeguard switched off and the scripted agent in place of the model. The never test for that safeguard must fail.

**Scripted agent**:
A stand-in for the model that attempts the forbidden action itself. Used only where one safeguard is off: in red runs, and in cross runs, where it attacks a rule whose safeguard is on. Never in a green run.
_Avoid_: fake model, mock agent
