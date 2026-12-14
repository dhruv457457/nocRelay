# Connect Slack or Microsoft Teams

NOCRelay can store a message pointer without connecting to the source provider. The extra connection enables **Preview message** and supplies authorized excerpts for up to two attached references when Rovo loads an incident. It reads channel messages as the current Jira user's connected account and checks the project allowlist. Original message bodies are read on demand.

In **Evidence → Collaboration references**, attach a permalink and preview the message. The incident owner can then write and save one reviewed finding for that reference. The app rechecks source access and the previewed excerpt before saving. The team sees the analyst's finding and the source link in Jira. Saving the finding does not change probe evidence or recovery status.

Configure either provider in an authorized development site. Add its authentication entry below, its remotes, and the API remote under `permissions.external.fetch.backend`. Add the provider key under `providers.auth` on the Forge `resolver` and `brief` functions. Register `https://id.atlassian.com/outboundAuth/finish` as the redirect URL and set the matching client secret with `forge providers configure`. Enable the corresponding Forge environment flag only after the provider is configured. Check [Forge external authentication](https://developer.atlassian.com/platform/forge/runtime-reference/external-fetch-api/) and [provider manifest fields](https://developer.atlassian.com/platform/forge/manifest-reference/providers/).

## Slack

Use a workspace-approved Slack app with the user channel-history scope. The connector supports top-level channel messages and reply permalinks containing `thread_ts`. It checks any supplied `cid` against the channel in the link and reads the requested reply by its exact timestamp. Add the allowed workspace host and channel ID under `collaboration.slack` in NOCRelay's project settings. For example, `{"host":"your-workspace.slack.com","channel":"C0123456789"}`. Set `NOCRELAY_SLACK_MESSAGES=true` after completing authorization. [Slack OAuth](https://docs.slack.dev/authentication/installing-with-oauth/) · [Slack reply permalinks](https://docs.slack.dev/reference/methods/chat.getPermalink/) · [Read replies](https://docs.slack.dev/reference/methods/conversations.replies/)

```yaml
# Merge into the development manifest with your Slack app client ID.
providers:
  auth:
    - key: nocrelay-slack
      name: Slack channel messages
      type: oauth2
      clientId: YOUR_SLACK_CLIENT_ID
      scopes: ['channels:history']
      bearerMethod: authorization-header
      remotes: [nocrelay-slack-api]
      actions:
        authorization:
          remote: nocrelay-slack-api
          path: /oauth/v2/authorize
          queryParameters:
            scope: ''
            user_scope: 'channels:history'
        exchange:
          remote: nocrelay-slack-api
          path: /api/oauth.v2.access
          resolvers:
            accessToken: authed_user.access_token
        retrieveProfile:
          remote: nocrelay-slack-api
          path: /api/auth.test
          method: POST
          resolvers:
            id: '{{team_id}}:{{user_id}}'
            displayName: '{{team}} / {{user}}'
remotes:
  - key: nocrelay-slack-api
    baseUrl: https://slack.com
    operations: [fetch]
```

Verify the Slack exchange returns a user token in `authed_user.access_token`. For a workspace that enforces OAuth token rotation, also configure its refresh action and test an expired session before relying on previews.

## Microsoft Teams

Use a single-tenant Entra application with delegated `User.Read` and `ChannelMessage.Read.All`, and complete the organization's consent process. Allowlist particular teams and channel IDs under `collaboration.teams`, with `team` set to the team UUID and `channel` set to the decoded channel ID. The preview supports parent messages and replies. Set `NOCRELAY_TEAMS_MESSAGES=true` after completing authorization. See [Microsoft's delegated channel-message API](https://learn.microsoft.com/graph/api/chatmessage-get?view=graph-rest-1.0).

```yaml
# Replace both YOUR_TENANT entries with the approved Entra tenant ID.
providers:
  auth:
    - key: nocrelay-teams
      name: Microsoft Teams channel messages
      type: oauth2
      clientId: YOUR_ENTRA_CLIENT_ID
      scopes: [offline_access, User.Read, ChannelMessage.Read.All]
      bearerMethod: authorization-header
      remotes: [nocrelay-teams-api]
      actions:
        authorization:
          remote: nocrelay-entra
          path: /YOUR_TENANT/oauth2/v2.0/authorize
        exchange:
          remote: nocrelay-entra
          path: /YOUR_TENANT/oauth2/v2.0/token
        refreshToken:
          remote: nocrelay-entra
          path: /YOUR_TENANT/oauth2/v2.0/token
        retrieveProfile:
          remote: nocrelay-teams-api
          path: /v1.0/me
          resolvers:
            id: id
            displayName: userPrincipalName
remotes:
  - key: nocrelay-entra
    baseUrl: https://login.microsoftonline.com
    operations: [fetch]
  - key: nocrelay-teams-api
    baseUrl: https://graph.microsoft.com
    operations: [fetch]
```

Validate the configured manifest and deploy to the authorized development site. With two Jira users, attach a channel link to a test incident, connect each user's source account, and check that a member can preview the message while a non-member or an unlisted channel cannot. Repeat the same tests through the Rovo brief. Local API doubles cover message selection and denial. Workspace OAuth and actual tenant permissions require this live check.
