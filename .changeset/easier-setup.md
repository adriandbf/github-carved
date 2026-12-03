---
'@carved/action': minor
---

Easier setup: the Action now publishes its images to the `output` branch itself (`push_to_branch`, default `output`) and can keep a "My year, carved" section in your README up to date (`update_readme`), so a workflow needs no checkout, cache or publishing steps. `github_user_name` now defaults to the repository owner and `style_pack` to `photoreal-marble`. A new `push_token` input sets the token used for publishing.
