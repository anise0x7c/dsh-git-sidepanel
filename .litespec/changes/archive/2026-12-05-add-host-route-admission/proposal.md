# Apply Host route admission on the 0.2.2 line

## Why
The supported `engines.dsh` range includes the 0.2.2 line, whose WebServer ignores a route's `auth: 'required'` and dispatches straight to the handler. There the plugin's local trust fence is the only gate, so a loopback caller with the bundle header is not checked against the Host's owner credential.

## What Changes
When a Host dispatches a route without an admitted Peer, the Host half asks `ctx.connection` to admit the request (`requestRejection`, or `admit` when only that entry point exists) and answers the reported rejection before any method check, body read or Git work. A 0.2.3-or-newer Host, which passes the admitted Peer, is unchanged, and a Host without Connection keeps the existing trust fence.

## Non-goals
- (optional) What this change deliberately leaves out.
