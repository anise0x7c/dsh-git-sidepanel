# Design

## Detecting a Host that admitted nothing

The two Host lines differ in dispatch shape, not in a capability flag. A
0.2.3-or-newer `WebServer` admits the route's owner Peer and passes it as the
handler's third argument; a 0.2.2 `WebServer` ignores `auth` and calls the
handler with only the request and response. The handler therefore treats an
absent Peer as "this Host did not admit" and applies the fallback, without
probing a version string or a private `WebServer` method.

## Which Connection entry point

The 0.2.2-rc.5 `Connection` exposes both `requestRejection` (the pre-auth route
helper the plugin needs) and the newer `admit`. A later 0.2.2 build may expose
only `admit`, and a 0.2.3 Host no longer exposes `requestRejection` at all but
never reaches the fallback. The helper prefers `requestRejection`, falls back to
`admit`, and answers a `peer` result as admitted. A Connection service with
neither entry point is treated as a refusal because the bundle cannot prove the
request was admitted.

## Failure policy

A thrown credential or Connection error returns 403 instead of letting the
request through. The fallback is a security gate, so its unknown and broken
states fail closed; a Host without a Connection service is the one deliberate
exception, because that composition never had Host admission and keeps the
existing local trust fence as its whole gate.
