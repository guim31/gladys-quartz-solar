# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

The integration stores in its `/data` volume the forecasts it read
(`forecasts.json`, with the rounded coordinates and the settings of each
installation) and the scene events already fired (`scene-events.json`). It
holds no secret: the Quartz Solar API needs no account nor key. It reads the
location of the houses of Gladys (`location: true`) and sends it to
`open.quartz.solar` over HTTPS, rounded to 0.01° (about 1 km), with the peak
power, tilt and orientation of each installation; nothing else leaves the
container. No port is opened.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the Quartz Solar API of Open Climate Fix.
