# Keep instance connections separate from sign-in

The desktop client combines workspaces from independent instances in one switcher. In a browser, each instance serves its own client and people can open separate instances in separate tabs. This keeps the list of other servers a person uses private from each web application.

The command line keeps a list of its own and acts at one instance at a time, which it names in each answer. Clients share no sessions with each other.

A client remembers an instance connection independently of the active account. It uses one account at a time per instance. Switching workspaces selects the account already signed in there.

The desktop client is an app of its own. People create an account, sign in, join and set a new password inside it, and no browser opens. The native part sends the password, to the instance on screen only and after that instance confirmed its identity. It keeps the session in the vault of the system. The page never gets it, and nothing saves or logs the password. The first version signed in through the browser, which made people type an address and then leave the app. That way stays in the native part for sign-in that lives on another website, which is the only reason to open a browser.

A session of the desktop client lets nobody else in. It cannot approve an app, a terminal or an agent, so that stays in the browser.

One field takes an address, an invitation, a setup link or a link for a new password, and the client finds out which it is. The secret of a link stays on the device until the instance that the link names has answered at that address. Links are pasted. The browser does not hand them to the app.

The desktop app can also set up an instance on the machine it runs on, for whoever uses the app. It is the same server that [setup installs](0012-installing-and-updating.md) and an instance like any other: the app installs it and looks after it, but talks to it only through a connection, with a session in the vault. So the command line and agents reach it too, it goes on when the app is closed, and nothing in the client is different for it except that it is called "This machine" and that the app can start, stop and remove it. It belongs to the person, so it needs no password of the system. It listens only on the machine itself. The app neither opens it to others nor offers a tunnel, because a laptop sleeps, moves between networks and holds everything its owner has. Whoever wants to work with others sets up a server.

An instance keeps its identity when it moves, and can have [two addresses at once](0007-addresses.md). A fresh installation at a reused address has a new identity. Neither a familiar address nor a matching instance identifier alone authorizes a client to send saved credentials to a new destination.
