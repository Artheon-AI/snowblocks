# Notes for the next release

Each pull request that changes what people get adds a file here, named after the change, such as `names-of-people.md`. It has one sentence that says what is new, for someone who uses Snowblocks and has never seen its code:

> People have a name and a photo, and a workspace has a picture.

If nobody notices the change, the sentence starts with `Nothing for users: ` and says why. It stays out of the notes.

`just check-notes BASE` asks for it. Until the first release, no pull request is asked. `just prepare-release` joins the sentences into `releases/VERSION.md`. [Make a release](../../docs/release.md) says the rest.
