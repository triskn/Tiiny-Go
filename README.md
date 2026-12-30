# Tiiny Go · Pocket Web Agent

**Agent Store integration preview · 0.1.8** for Linux ARM64. This branch runs the Tiiny Go workspace inside a container. The [Mac Live 0.1.7 guide](https://github.com/triskn/Tiiny-Go/blob/main/docs/guide.md) covers a separate Mac-hosted preview.

Pair a trusted phone to chat, review a voice draft, import text or schedule a task. The workspace and scheduler live on the container host. Leave that host running with the same private volume and a valid model grant. The Store configuration keeps model management, automatic Tailscale discovery and public guest tunnels off.

**Deployment status.** This is a source branch for integration testing. Store approval, TiinyOS installation, automatic owner approval, actual Pocket inference and physical phone routing still need verification. An operator must be able to run the private link command below. An installation that only injects model settings stops at the setup page until an owner is approved.

## Model selection

Open **Models** to check the detected chat and speech models. Tasks refresh the inventory before running. Dictation checks again before sending audio. If a model is still loading or its state is inconsistent, voice input stays unavailable until a ready recognizer is found. Chat can continue without voice.

Set either model ID during installation to keep that default. When a pinned model is unavailable, the corresponding task or dictation stays unavailable. You can still select another available model for a chat.

## Build and test

From the root of the `agent-store` branch, use a Linux ARM64 Docker engine or an ARM64-capable builder. Neither command needs a model key. A new build needs access to the official Alpine image and signed package repositories.

```sh
docker compose config --quiet
docker buildx build --platform linux/arm64 --load -t tiiny-go:store .
```

Run the Store entry point tests in an isolated container. They start their own loopback server with temporary data and synthetic responses. They do not publish ports, open a microphone or use real credentials.

```sh
docker run --rm --pull=never --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --tmpfs /tmp:size=64m,mode=1777 \
  --mount "type=bind,src=$PWD/tests,dst=/checks,readonly" \
  tiiny-go:store python3 -IB /checks/store_check.py --app /app
```

The additional `tests/integration.py` suite exercises the underlying two-listener service with synthetic speech, scheduled work, restarts and revocation. Substitute that script for `store_check.py` in the test command. Browser tests use Playwright and Chromium with simulated audio.

## Configure the Store service

Select `triskn/Tiiny-Go` and branch `agent-store`. The root [Compose file](compose.yaml) declares one UI port, TCP 8080. The platform builds the [Dockerfile](Dockerfile), replaces the build with its registry image and assigns a host port. Keep one instance and a persistent named volume for `/data`.

| Runtime variable | Behavior |
| --- | --- |
| `TIINY_BASE_URL` | Defaults to `http://host.docker.internal:8800/v1` on the Docker bridge. A gateway prefix and an optional trailing `/v1` are supported. |
| `TIINY_API_KEY` | Inject a scoped bearer grant at runtime. An omitted key leaves the workspace locked. Recreate the container to rotate it. |
| `TIINY_PUBLIC_ORIGIN` | Optional trusted HTTPS origin including the actual host port. If unset, the operator registers it on first use. |
| `TIINY_CHAT_MODEL` and `TIINY_ASR_MODEL` | Optional specific IDs. By default the server checks `/v1/models` for available chat and speech models. Tasks use the first available chat model. Use an explicit ID if model choice matters. |

The configured gateway can route requests to local or cloud models. Check the route before sending private content. The backend uses `/v1/chat/completions` for streaming and `/v1/asr/recognize` for speech. A missing model needs attention in TiinyOS. The service never sends the gateway grant to the browser. Keep environment dumps, full Compose configuration and private links out of support reports.

## Approve the owner

1. Use the assigned HTTP address to open the setup page. HTTP `/healthz` reports liveness only. Neither path grants access.
2. Confirm the trusted device hostname and assigned port through the platform. On the host, run the following command in the deployed Compose project, substituting that hostname and port. The example is a placeholder. A trusted launcher can run the same program in the container as UID 10001 after checking owner authority.

   ```sh
   docker compose exec -T go python3 -IB /app/code/store.py link https://pocket.example:51437
   ```

3. Verify the HTTPS fingerprint through a trusted channel. Open the private link within five minutes. It works once. For a fresh link on the same deployment, repeat the command without the origin. The operator must deliver this link privately.
4. From **Device & pairing → Same Wi-Fi**, choose **Pair phone** and scan the new code on a trusted phone. A browser-trusted certificate and microphone permission are needed for dictation. A phone shares the personal workspace.

The same TCP port accepts a plain launch request and a direct TLS connection. After setup the launch page redirects to the approved HTTPS manager. The platform must preserve TLS and the original host and port. A plaintext-only reverse proxy cannot carry this flow. If the assigned address changes, set `TIINY_PUBLIC_ORIGIN` to the new address, recreate the service with the original volume, confirm the new fingerprint and pair again.

## Local preview

For a local test with an authorized gateway, set the gateway variables privately in the host environment. The production Compose file leaves port selection to the installer. A local one-off service can instead bind loopback.

```sh
docker compose build
docker compose run -d --name tiiny-go-test -p 127.0.0.1:51437:8080 go
docker exec tiiny-go-test python3 -IB /app/code/store.py link https://127.0.0.1:51437
```

Only the host browser can reach this loopback example. Stop it with `docker stop tiiny-go-test`. Keep the named data volume if you need the workspace. See [data and access](SECURITY.md) and [third-party notices](THIRD_PARTY_NOTICES.md).
