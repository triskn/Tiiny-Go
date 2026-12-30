<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cover-dark.png">
  <img src="docs/images/cover-light.png" width="100%" alt="Tiiny Go on a laptop and a phone, showing the same browser workspace.">
</picture>

<p align="center">
  <a href="docs/guide.md"><strong>User guide</strong></a> &nbsp;·&nbsp;
  <a href="docs/web-agent.md">Set up the Web Agent</a> &nbsp;·&nbsp;
  <a href="docs/help.md">Troubleshooting</a> &nbsp;·&nbsp;
  <a href="SECURITY.md#pocket-web-agent">Data and access</a>
</p>

# Tiiny Go

Start a conversation on your computer and pick it up on your phone. **Tiiny Go** gives both browsers access to the same chats and tasks on your Tiiny Pocket. You don’t need a separate mobile app.

## Connect your phone

1. Open Tiiny Go on your computer using your one-time manager link. If you’re setting up **Web Agent 0.1.8** for the first time, follow the [setup guide](docs/web-agent.md) to configure model access and authorize the owner.
2. Connect your phone to the same trusted Wi-Fi as your Pocket. On your computer, choose **Device & pairing → Pair phone**.
3. Scan the code with your phone’s camera. Open a recent chat and ask your next question.

Only pair a phone you trust. It can read and delete chats, create tasks and cancel schedules. Tiiny Go remembers the phone for up to 30 days by default.

## Try it across two screens

**Ask about a document.** On your computer, import a recipe from a PDF with selectable text. Keep the recipe in the text box, choose **Add to draft**, and ask how to make two servings. In the kitchen, open the same chat on your phone and ask what you can prepare ahead of time.

**Dictate a follow-up.** When **Voice Input** is ready, tap the microphone, speak and tap **Done**. You can edit the transcript before sending it.

**Schedule a task.** Open **Tasks** to turn meeting notes into action items or schedule work to run once or daily. You can close the tab and check the result later while the Web Agent stays online.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/agent-dark.png">
  <img src="docs/images/agent-light.png" width="100%" alt="The Models panel and a phone chat about tomato bruschetta, with a follow-up question ready to edit.">
</picture>

*The screenshots use sample data. Open **Models** to see which chat and speech models are ready on your system.*

The TiinyOS gateway can route requests to local or cloud models. Check your settings before sharing sensitive material. [See what happens to files, voice clips and messages](SECURITY.md#pocket-web-agent).
