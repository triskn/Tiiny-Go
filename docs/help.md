[Tiiny Go](../README.md) / Troubleshooting

# Troubleshoot Tiiny Go

## Opening the workspace

| What you see | What to check |
| --- | --- |
| Model access required | The operator needs to grant model access in TiinyOS and recreate the container with the updated settings. |
| Waiting for owner approval | Ask the operator for a [one-time manager link](web-agent.md#approve-the-owner). Model access alone doesn’t unlock the workspace. |
| Invalid or expired link | The manager link works once and expires after five minutes. Request a fresh one privately. |
| The certificate fingerprint differs | Stop and verify the device address, port and certificate with the operator. |
| Chat is unavailable | Open **Models**. Check that TiinyOS has a chat model ready and that Tiiny Go can use it. |

## Pairing a phone

Connect the phone to the same trusted Wi-Fi as your Pocket. On your computer, open **Device & pairing → Pair phone** and scan a new code. The code expires after five minutes. If the phone cannot reach the page, check the approved hostname, port and HTTPS certificate with your operator.

A temporary pairing ends when the service restarts. Pair the phone again if its access has expired. To remove an old phone, open **Device & pairing → Paired phones** and select **Remove**.

## Voice input

Open **Models** and check **Voice Input**. Chat and dictation use separate models. You can keep typing while the speech model loads.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/models-dark.png">
  <img src="images/models-light.png" width="432" alt="Sample model status with Chat &amp; Tasks and Voice Input both ready.">
</picture>

*Example model status. Your model names may differ.*

- If the microphone is unavailable, use a browser that trusts the HTTPS certificate and allow microphone access for the page.
- If speech recognition is unavailable, check that the configured speech model is loaded in TiinyOS and accessible to Tiiny Go.
- If recording stops, keep the page visible and try a short sentence. Tap **Done** to transcribe it.

## Documents and tasks

If a PDF yields no text, check that you can select the text and that the file is unencrypted. Run text recognition on scanned pages before importing them.

If a scheduled task has no result, open **Tasks** and check its status before submitting it again. Check the scheduled time, the Web Agent’s connection to TiinyOS and the availability of its default chat model.

[Report a reproducible problem](https://github.com/triskn/Tiiny-Go/issues/new?template=bug.yml) using a fictional example. For security concerns, follow the [private reporting instructions](../SECURITY.md#reporting).
