# Share one sync engine across blocks

The same record can appear on several screens while a teammate or an agent changes it. Snowblocks maintains one local view of each loaded record within its instance, account and workspace. Blocks use a common sync engine so every screen handles pending edits, incoming changes and reconnection consistently.

The instance authorizes operations and tells clients what changed. Clients layer pending edits over confirmed data until the corresponding changes arrive or the instance rejects the edit. A late save response cannot replace newer state. Blocks can still ask the server to search, compute totals or select pages from a large dataset.

Clients may keep a bounded cache of confirmed data across launches. Save the data and its sync position together. Recheck access before displaying cached workspace content after a restart. If the cache is missing or continuity is uncertain, load a fresh authorized copy. Losing the cache must only cost a reload.

Reliable work such as sending invitations belongs to the server. A client can miss intermediate changes and still recover the current view, so its update stream cannot drive those actions.

**One thing is kept that the server does not have yet: the title and text of a note** that somebody is writing. A lost cache costs a reload, and a lost page of notes cannot be loaded again. The text stays on the machine for the account and the workspace that wrote it, until the server has it, also after a restart. Nobody else who signs in on the machine sees it. The note says "Not saved yet" until then, and what is sent later is [put together line by line](0027-notes-that-several-people-write.md). Everything else still needs a connection, and nothing counts as saved before the server says so.
