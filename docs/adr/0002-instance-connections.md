# Keep instance connections separate from sign-in

The desktop client combines workspaces from independent instances in one switcher. In a browser, each instance serves its own client and people can open separate instances in separate tabs. This keeps the list of other servers a person uses private from each web application.

The command line keeps a list of its own and acts at one instance at a time, which it names in each answer. Clients share no sessions with each other.

A client remembers an instance connection independently of the active account. It uses one account at a time per instance. Switching workspaces selects the account already signed in there.

An instance keeps its identity when it moves, and can have [two addresses at once](0007-addresses.md). A fresh installation at a reused address has a new identity. Neither a familiar address nor a matching instance identifier alone authorizes a client to send saved credentials to a new destination.
