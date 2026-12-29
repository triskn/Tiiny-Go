[Tiiny Go](../README.md) / Start here

# Set up Tiiny Go Live

This guide covers the **0.1.7 private preview**. You need a Tiiny Pocket selected in TiinyOS, an Apple silicon Mac running macOS 13 or later, the preview app from your host and a phone with a browser. The examples below use simulated data.

## Connect the Mac

1. Use a trusted private network. The Mac sends sign-in and model requests to Pocket over unencrypted HTTP. Check the Pocket address in TiinyOS before entering credentials.
2. In TiinyOS, load a chat model. For dictation, also load `Qwen/Qwen3-ASR-1.7B`.
3. Open **Tiiny Go Live**. If the selected Pocket is missing, choose **Search again**. Stop if the address does not match.
4. Select **Pocket password** or **Model API key**, enter it on the Mac, confirm the trusted network and click **Open Tiiny Go**. Keep Live open and the Mac awake.
5. Try a text question. To offer dictation, click the model name at the top of Live and check that **Voice Input** says **Ready**. [Get help with voice input](help.md#voice-input).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/workspace-dark.png">
  <img src="images/workspace-light.png" width="100%" alt="Live workspace with the chat composer and Tasks menu on the Mac.">
</picture>

## Personal phone

Put your own phone on the same trusted Wi-Fi as the Mac. Open **Device & pairing → Same Wi-Fi** and decide whether to remember it. Select **Pair phone** and scan with the phone camera. If your browser asks about the local certificate, verify its SHA-256 fingerprint against the Mac. Stop if you cannot verify it.

A temporary pairing lasts up to 24 hours and ends when Live restarts. A remembered pairing can last up to 30 days. To revoke it, select **Remove** under **Paired phones** on the Mac. Closing the browser leaves the pairing active.

## Guest access

1. Choose **Device & pairing → 5G guest access**. Confirm the Mac has internet access. A guest can use mobile data or Wi-Fi.
2. Click **Create 5G QR code**. Wait for the link check to finish, then show the code to one person. Create a fresh code for the next guest.
3. Ask the guest to check for **Guest** and a countdown at the top of the page. Try asking *What should I pack for a morning hike?*
4. On the Mac, choose **End access** for one visitor or **Stop access** for everyone. Visitors can also tap the countdown and choose **End session**.

Cloudflare relays guest content over a temporary public link. Keep the link and QR code private. Unused codes expire in 5 minutes. Each session lasts 30 minutes from scanning, with up to 3 active guests. Save any result you need before the session ends.

## Tasks and drafts

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="images/home-dark.png"><img src="images/home-light.png" width="43%" alt="Chat on a paired phone"></picture>
  &nbsp; &nbsp;
  <picture><source media="(prefers-color-scheme: dark)" srcset="images/tasks-dark.png"><img src="images/tasks-light.png" width="43%" alt="Tasks and meeting notes on a paired phone"></picture>
</p>

On a paired phone, tap **Tasks → Meeting notes**. Paste this sample and submit it.

> The team chose the blue cover. We still need a title. The editor will send three options by Friday.

Check whether the result separates the decision from the open question and gives the action to the editor. You can schedule a task once or daily. Guests can run one-time tasks only.

For a document, tap the paperclip and choose a text-based PDF, DOCX, TXT, MD or CSV file up to 10 MB. The file goes to the host for extraction as soon as you choose it. Review the text and select **Add to draft** before sending. Scanned pages need selectable text.

For dictation, tap the microphone, speak for up to 18 seconds and tap **Done**. Check the editable transcript, then send it yourself.

[Troubleshooting](help.md) · [Data and access](../SECURITY.md) · [Back to the overview](../README.md)
