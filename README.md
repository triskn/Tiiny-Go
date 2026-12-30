<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cover-dark.png">
  <img src="docs/images/cover-light.png" width="100%" alt="Tiiny Go. Your Pocket, on any screen. Tiiny Pocket beside a phone running the chat interface.">
</picture>

<p align="center">
  <a href="https://github.com/triskn/Tiiny-Go/tree/agent-store"><strong>Web Agent source and setup</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/triskn/Tiiny-Go/blob/agent-store/SECURITY.md">Data and access</a> &nbsp;·&nbsp;
  <a href="docs/guide.md">Mac Live guide</a>
</p>

**Tiiny Go** lets you chat from your phone’s browser, dictate a draft, ask about a passage in a PDF or schedule a task.

## Pocket Web Agent 0.1.8

The Web Agent automatically finds available chat and speech recognition models through the TiinyOS gateway. Open **Models** to see which ones are ready. If you prefer a specific model, you can set its ID during setup.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/agent-dark.png">
  <img src="docs/images/agent-light.png" width="100%" alt="The Models panel shows Chat &amp; Tasks and Voice Input ready. A paired phone shows a recipe and an editable follow-up question.">
</picture>

*Web Agent screens with simulated model status and a sample conversation.*

**Agent Store integration preview.** The [agent-store branch](https://github.com/triskn/Tiiny-Go/tree/agent-store) includes the Linux ARM64 build and setup instructions. Store approval, installation through TiinyOS and testing on a physical Pocket are still pending.

1. Have the operator grant model access and issue a private manager link after approving the owner.
2. Open the link and choose **Device & pairing → Pair phone**. Scan the code on your own phone over the same Wi-Fi network.
3. Tap the microphone to dictate a question. Review the draft, then send it.

Paired phones share chats and tasks. The Store preview has no public guest links. Check your gateway settings before sending private material, as requests can go to local or cloud models.

## Tiiny Go Live 0.1.7 for Mac

This separate private preview lets invited testers offer temporary guest access. Keep Live open and your Mac awake. Requires an Apple silicon Mac running macOS 13 or later.

[Set up Live](docs/guide.md) · [Invite a guest](docs/guide.md#guest-access) · [Troubleshoot voice input](docs/help.md#voice-input) · [Live data and access](SECURITY.md)
