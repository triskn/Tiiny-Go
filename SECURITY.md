[Tiiny Go](README.md) / Security

# Data and access

## Pocket Web Agent

Tiiny Go keeps chats, tasks, remembered phones, the HTTPS identity and optional push subscriptions in the Web Agent’s persistent volume. A paired phone can read and delete chats, create tasks and cancel schedules. Pair only devices you trust. The default **Remember this phone** setting grants access for up to 30 days.

Closing a browser tab leaves the phone paired. To revoke access, open **Device & pairing → Paired phones** on your computer and choose **Remove**. Revoking access cannot erase copies already saved on the phone.

### Where your data goes

| Action | What happens |
| --- | --- |
| Import a document | Selecting the file sends it to the Web Agent for text extraction, even before you send a message. |
| Send a message | The configured model gateway receives recent conversation context, including document excerpts you submit. |
| Dictate or transcribe audio | The gateway receives recorded audio for transcription. You can review the text before sending it in a chat. |
| Run a task | The gateway receives the task instructions. Scheduled work runs on the Web Agent host. |
| Enable web search | The approved query goes to Parallel. Scheduled searches repeat the query on each run. |
| Enable task alerts | The browser’s push provider handles notifications without task text. |

The TiinyOS gateway can route requests to local or cloud models. Check routing and retention settings before using sensitive content.

### Operator settings

- Use a trusted private network, a dedicated hostname and a trusted HTTPS certificate. Browser cookies can cross ports on the same hostname.
- Register the HTTPS origin and deliver the single-use manager link and certificate fingerprint through trusted channels. The HTTP setup page accepts no credentials.
- The scoped model key authorizes backend model requests. Keep it out of Git, browser forms, logs and screenshots. The default Docker bridge connection uses HTTP. Use HTTPS if the gateway is outside the trusted device.
- The container runs as UID 10001 with a read-only root filesystem. Protect the private volume and restrict access to the Docker engine.

## Reporting

Keep security and privacy reports out of public issues. Use **Security → Advisories → Report a vulnerability** on this repository when available. If the button is unavailable, contact your Tiiny Go operator privately.

Include the Tiiny Go version, the step you tried, the expected behavior and what happened with synthetic data. Omit real links, QR codes, device addresses, credentials, recordings, private files and chat transcripts.
