# @carved/action

## 1.4.1

### Patch Changes

- 9df0a18: Carve the photoreal-marble busts organically from the top down, without boxy facets (pack 3.0.1).

## 1.4.0

### Minor Changes

- 81d989c: Five more busts in the photoreal pack (Head of David, George Washington, Venus de Milo, Zeus of the Artemision and Apollo Belvedere), chosen automatically from 2027 or by id now. Frames download from per-statue releases.

## 1.3.0

### Minor Changes

- 6f9b8b9: The statue now turns slowly on its plinth after each month's reveal (with the photoreal-marble 2.0.0 pack; still for reduced motion), and from about October its surface shows your pace: polished when you're on pace for your goal, worked when a little behind.

## 1.2.0

### Minor Changes

- d800a04: Personal statues: from 2026 the statue is picked to suit how you contribute between January and March (steady, sprinter, weekender or quiet), and a new `statue` input lets you choose one. The chisel animation now scales with your last 30 days compared with your usual month, and the caption shows your streak once it reaches a week. Earlier years keep the statue they had.

## 1.1.0

### Minor Changes

- c57fa3e: Easier setup: the Action now publishes its images to the `output` branch itself (`push_to_branch`, default `output`) and can keep a "My year, carved" section in your README up to date (`update_readme`), so a workflow needs no checkout, cache or publishing steps. `github_user_name` now defaults to the repository owner and `style_pack` to `photoreal-marble`. A new `push_token` input sets the token used for publishing.

## 1.0.0

### Major Changes

- b159dfe: First release of the GitHub Carved Action: monthly carving with light, dark and auto themes, the December Wrapped README image, and Wrapped share images and reveal videos (`.png`, `.gif`, `.mp4` outputs, which need ffmpeg).
