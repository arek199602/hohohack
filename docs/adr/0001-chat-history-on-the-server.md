# Chat history lives on the server, bound to the signed-in customer

The e2e-ai-chat template we start from sends the whole chat history from the browser on every turn. We keep each conversation on the server instead, tied to the signed-in customer, and the browser sends only the new message. A user switch starts a new, empty conversation. Clearing the history only in the browser would be a safeguard the juror can get around by replaying an old request, and the Data rule promises that one customer's data never reaches the model while another customer is signed in.
