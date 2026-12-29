[Tiiny Go](README.md) / Security

# Data and access in Tiiny Go Live

These notes cover the Mac-hosted 0.1.7 private preview. Pocket runs the model. The Mac hosts the web interface and stores the personal workspace.

| Connection | What travels over it |
| --- | --- |
| Personal phone to Mac | The phone connects over HTTPS. A paired phone can read tasks and manage chats. Only pair a device you trust. |
| Guest phone to Mac | A temporary public URL uses Cloudflare to relay messages, files, audio and replies. Use non-sensitive examples. |
| Mac to Pocket | Sign-in and model requests travel over unencrypted HTTP. Use a trusted private network and verify the device address before signing in. |
| Optional services | When Web search is on, the search query goes to Parallel. Scheduled searches repeat that query. Optional task alerts use the browser’s push service without task text. |

## What stays after a session

Live keeps personal chats and tasks on the Mac. Closing a tab does not revoke a paired phone. Use **Device & pairing → Paired phones → Remove** to revoke it.

Each guest has a separate in-memory history. Ending a session removes access to that history. It cannot recall anything already copied by a guest or relayed over the network. Use **End access** for one guest or **Stop access** for all guests.

Choosing a file uploads it for processing before you send a message. Dictation sends audio for transcription when you finish recording. Review the extracted text or transcript before adding it to a conversation.

## Reporting

Please keep security and privacy reports out of public issues. Use **Security → Advisories → Report a vulnerability** on this repository when available. If you cannot see the button, contact the person who provided your preview through the same private channel.

Include the version, which access mode you used, the expected behavior and what happened with synthetic data. Do not include an actual QR code, invitation URL, device address, token, password, recording, private file or chat transcript.
