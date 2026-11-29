# Backlog

Items that must become tasks in the spec named in each entry. Remove an entry once it exists in that spec's `tasks.md`.

## checkout-web

## hardening-and-docs (README)
- [ ] **DOC-01 Accepted risk: delivery and customer data by id.** `GET /deliveries/:id` and `GET /customers/:id` return personal data (name, phone, address, email, document) to anyone who knows the id. Accepted because ids are ULIDs with 80 random bits, there is no listing endpoint and there is a rate limit. State it in the README security section with the production fix (authentication or a signed, short-lived access token per order).

