-- Every row would have the same index key, so only one identity can exist.
CREATE UNIQUE INDEX one_installation ON installation ((true));
