[Tiiny Go](../README.md) / User guide

# Use Tiiny Go on your computer and phone

Tiiny Go Web Agent 0.1.8 lets you use the same workspace in both browsers. Start with the private manager link for your Tiiny Pocket. If you manage the installation yourself, [configure the Web Agent and authorize the owner](web-agent.md#approve-the-owner) first.

## Open your workspace

1. Open the one-time link on your computer within five minutes. If the browser asks you to verify the certificate, compare the fingerprint with the one the operator provided through a trusted channel. Stop if they differ.
2. Open **Models**. Check **Chat & Tasks** before starting a conversation. Dictation also needs **Voice Input** to be ready.
3. Start a chat. For a quick test, ask “What can I make for lunch with tomatoes, basil and bread?”

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/workspace-dark.png">
  <img src="images/workspace-light.png" width="100%" alt="The Tiiny Go workspace on a computer with New chat, Tasks and Search chats in the sidebar.">
</picture>

## Pair your phone

Connect your phone to the same trusted Wi-Fi as your Pocket. On your computer, open **Device & pairing**, choose whether to remember the phone, then select **Pair phone**. Scan the QR code with your phone camera within five minutes. Keep the code private.

Open the lunch conversation in your phone’s browser and ask, “Which steps can I do an hour ahead?” Your phone can also see the rest of your chats and tasks.

**Remember this phone** is selected by default and keeps the pairing for up to 30 days. Clear it for a temporary pairing that lasts up to 24 hours and ends if the service restarts. Closing the tab leaves access in place. To revoke it, open **Device & pairing → Paired phones** on your computer and choose **Remove** next to that phone.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="images/home-dark.png"><img src="images/home-light.png" width="40%" alt="Chat in a paired phone browser"></picture>
  &nbsp; &nbsp;
  <picture><source media="(prefers-color-scheme: dark)" srcset="images/tasks-dark.png"><img src="images/tasks-light.png" width="40%" alt="Tasks on a phone, including Meeting notes and Schedule a task"></picture>
</p>

*These screens use sample data. Your models and conversations will vary.*

## Dictate a message

Use a browser that trusts the HTTPS certificate and allow microphone access when prompted. Tap the microphone, speak for up to 18 seconds and tap **Done**. Your recording goes to the configured speech model for transcription. Edit the draft and tap **Send** when you’re ready.

## Ask about a document

Use the paperclip to choose a PDF, DOCX, TXT, MD or CSV file up to 10 MB. Selecting a file sends it to the Web Agent for text extraction. Scanned PDFs need text recognition first.

In the editable text box, keep the passage you want to discuss. Choose **Add to draft**, add your question and send the message. For example, ask “Which dates are firm, and which ones are still tentative? Quote the lines you used.”

## Run a task

Open **Tasks → Meeting notes** and try this sample.

> We chose the blue cover. The title is still open. The editor will send three options by Friday.

Check that the result separates the decision from the open question and assigns the next step to the editor. Include any text the task needs in its instructions. Tasks don’t read your chats.

Use **Schedule a task** to run a task once or daily. Keep the Web Agent running with access to a chat model. You can close the browser and return to **Tasks** for the result.

[Troubleshooting](help.md) · [Data and access](../SECURITY.md#pocket-web-agent) · [Web Agent setup](web-agent.md)
