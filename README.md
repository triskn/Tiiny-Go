<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cover-dark.png">
  <img src="docs/images/cover-light.png" width="100%" alt="Tiiny Go. Your Pocket, on any screen. Tiiny Pocket beside a phone running the chat interface.">
</picture>

<p align="center">
  <a href="docs/guide.md"><strong>Get started</strong></a> &nbsp;·&nbsp;
  <a href="docs/guide.md#guest-access">Guests</a> &nbsp;·&nbsp;
  <a href="docs/help.md#voice-input">Voice</a> &nbsp;·&nbsp;
  <a href="docs/help.md">Help</a>
</p>

**Tiiny Go Live** lets you chat with a model on Tiiny Pocket from your phone’s browser. Pair your own phone to pick up a conversation, or give a visitor a one-time code to try Pocket with a separate history.

Your Mac hosts the workspace. Keep it awake with Live open while you use your phone or run scheduled tasks.

> **Private preview · 0.1.7** for Apple silicon Macs running macOS 13 or later. This repository contains the guide and examples. The app is available to invited testers only.

## Let someone try your Pocket

On the Mac, open **Device & pairing → 5G guest access → Create 5G QR code**. Your guest can scan it on mobile data or Wi-Fi and ask a question without installing an app.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/guest-dark.png">
  <img src="docs/images/guest-light.png" width="100%" alt="On the Mac, the host selects 5G guest access. On the phone, a guest asks what to pack for a hike.">
</picture>

*Example screens from the preview with simulated device status and a sample conversation.*

Each code works once and expires after **5 minutes** if unused. Each guest gets **30 minutes** after scanning. You can host up to **3 guests** at a time with a different code for each person.

Cloudflare relays guest traffic through your Mac. Use sample material and keep private files out of guest sessions.

## Use your own phone

Choose **Same Wi-Fi → Pair phone** for a phone you trust. It can read your tasks and manage your chats.

| What you want to do | Where to start |
| --- | --- |
| Turn a transcript into action items | Open **Tasks → Meeting notes** and paste the text. |
| Ask about a passage in a PDF | Import the file, review the extracted text and add the passage to your draft. |
| Dictate a question | Check that **Voice Input** says **Ready** on the Mac. Tap the microphone and review the draft before sending. |

[Pair a phone](docs/guide.md#personal-phone) · [Try a task](docs/guide.md#tasks-and-drafts) · [Check voice input](docs/help.md#voice-input) · [Data and access](SECURITY.md)
