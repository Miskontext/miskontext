# Handoff notes from the previous developer

Hey! I built the current site last year. Here's what you need.

## Access

Credentials are where they always are. Ping me if you can't find them, though I'm traveling most of November.

The site runs on the same host as last time. Staging is at staging.juniperandrye.example, it has a password, ask around.

## Making changes

- Theme files live in `/theme`. The menu is currently a hard-coded HTML block in `templates/page.menu.html`.
- Run the script before deploying or the CSS won't build.
- Deploy like always: push to the live branch.

## Gotchas

- Don't touch the checkout templates, the payment plugin breaks if you look at it wrong.
- Image sizes: keep them small, the usual sizes.

Good luck!
