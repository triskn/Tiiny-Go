[Tiiny Go](../README.md) / Troubleshooting

# Troubleshooting Live 0.1.7

## Voice input

> Speech recognition is unavailable. Please try again later.

You can still type your question. Pocket uses a separate model for dictation, so chat can work while voice is unavailable.

**Using a guest code?** Ask the person who gave you the code to check **Voice Input** on their Mac. Tell them whether the warning appeared as soon as you tapped the microphone, while recording or after you tapped **Done**.

**Hosting the session or using your own phone?**

1. On the Mac, click the model name at the top of Tiiny Go Live and find **Voice Input**.
2. If it says **Not loaded**, open **Models** in TiinyOS on the Mac. Find **Qwen3-ASR-1.7B** and load it on the selected Pocket. If it’s already loaded, check that the account or model key used by Live can access `Qwen/Qwen3-ASR-1.7B`.
3. Once **Voice Input** says **Ready**, tap the microphone on the phone again. In 0.1.7 the previous warning can stay on screen after voice becomes available.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/models-dark.png">
  <img src="images/models-light.png" width="432" alt="Sample model panel with Chat & Tasks and Voice Input both marked Ready.">
</picture>

*Example of the model menu when both chat and voice are ready.*

### If recording still fails

| What you see | What to try |
| --- | --- |
| A request for microphone access | Allow the browser to use the microphone for this page if you want to dictate. You can keep typing if you prefer. |
| No audio input | Check the microphone and close any other app using it. |
| Pocket is busy | Wait for the current reply or task to finish before recording. |
| Recording interrupted | Keep the page open and visible. Tap the microphone again to start a new recording. |
| Recording too short or no speech detected | Speak a short sentence close to the microphone, then tap **Done**. |
| The same warning during recording or after **Done** | Ask the host to recheck **Voice Input**. If it still says **Ready**, try a short, non-sensitive phrase. If that fails, [report the step that failed](#reporting-a-problem) without sharing the recording. |

## Connection and access

| Symptom | What to check |
| --- | --- |
| Pocket is missing on the Mac | Select the device in TiinyOS, check local network access and choose **Search again**. |
| The workspace won’t open | Confirm a chat model is loaded and available to the chosen account or key. |
| A personal phone can’t connect | Check the phone and Mac are on the same trusted Wi-Fi. Check the certificate fingerprint on the Mac. |
| Guest code expired or already used | Ask for a new one. Each code admits one guest and expires after 5 minutes if unused. |
| No new guest code | Check the Mac’s internet access. Cancel any unused code and check the three-guest limit. |
| A task stopped | Check Live is still open and the Mac is awake. Review the task history before submitting it again. |
| PDF import returns no text | Check that the PDF contains selectable text and is not encrypted. |

## Reporting a problem

Use the bug form for reproducible problems. Include the app version, operating system, browser, connection type and the exact step that failed. Replace personal material with a short example. Leave out QR codes, addresses, private links, logs and credentials.

[Report a security concern privately](../SECURITY.md#reporting) · [Setup guide](guide.md)
