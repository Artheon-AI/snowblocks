# Share one sync engine across blocks

The same record can appear on several screens while a teammate or an agent changes it. Snowblocks maintains one local view of each loaded record within its instance, account and workspace. Blocks use a common sync engine so every screen handles pending edits, incoming changes and reconnection consistently.

The instance authorizes operations and tells clients what changed. Clients layer pending edits over confirmed data until the corresponding changes arrive or the instance rejects the edit. A late save response cannot replace newer state. Blocks can still ask the server to search, compute totals or select pages from a large dataset.

Clients may keep a bounded cache of confirmed data across launches. Save the data and its sync position together. Recheck access before displaying cached workspace content after a restart. If the cache is missing or continuity is uncertain, load a fresh authorized copy. Losing the cache must only cost a reload.

Reliable work such as sending invitations belongs to the server. A client can miss intermediate changes and still recover the current view, so its update stream cannot drive those actions.
