# Privacy

QuorX runs on your computer. It has no account, no analytics and no telemetry, and it sends nothing to its authors.

## What stays on your computer

- Your chats, projects, settings and keys (in `data/`, or the folder the installed app asks for).
- Logs of runs, checks and costs (in `logs/`). The numbers in News that are about your computer are worked out from
  these logs on your computer and never uploaded.
- A problem report (⚙ About → Report a problem). It is a zip of the end of those logs with API keys, tokens, emails,
  your user name and local paths taken out, saved to a folder you pick. QuorX never sends it: you decide whether to
  attach it to an issue.
- Your project files. QuorX's own working files for a project (undo history, trash, snapshots) stay in its hidden
  `.quorx/` folder.

## What leaves your computer, and why

| Where | What is sent | When |
|---|---|---|
| [OpenRouter](https://openrouter.ai) | Your messages and what the agent works with (file contents, command output, screenshots) go to the models you pick, as any AI app must send them | Every model call, under your own OpenRouter key and their [privacy policy](https://openrouter.ai/privacy) |
| A model maker's own API (OpenAI, Anthropic, Google Gemini, Moonshot, Meta, xAI, DeepSeek, Mistral, Z.AI, Qwen, MiniMax, Groq, Cerebras) | The same as for OpenRouter, for the calls that run there | Only when you add that provider's key in ⚙ Settings → Providers & keys and a chat, helper or decider uses one of its models, under your own key and that provider's privacy policy |
| [ToAPIs](https://toapis.com) | The same as for OpenRouter, for the calls that run there; for pictures, videos and music, the prompt and any start picture (uploaded to ToAPIs so the job can use it) | Only when you add a ToAPIs key in ⚙ Settings → Providers & keys and a chat, helper, decider or paid tool uses one of its models, under your own key and ToAPIs' privacy policy |
| [OpenUncensored](https://openuncensored.com) | The same as for OpenRouter, for the calls that run there; for pictures and videos, the prompt and any reference or start picture | Only when you add an OpenUncensored key in ⚙ Settings → Providers & keys and a chat, helper, decider or paid tool uses one of its models, under your own key and OpenUncensored's privacy policy |
| [ElevenLabs](https://elevenlabs.io) | The text to read aloud, the description of a song or sound effect (with any lyrics), and the voice chosen | Only when you add an ElevenLabs key in ⚙ Settings → Providers & keys and a voice-over, read aloud, the assistant's voice, music or a sound effect uses one of its models, under your own key and ElevenLabs' privacy policy |
| A coding-plan subscription (OpenCode Go, Command Code, the Z.AI, Kimi, Alibaba and MiniMax plans) | The same as for OpenRouter, for the calls that run there | Only when you add your plan key in ⚙ Settings → Providers & keys and a chat uses one of its models, under that service's privacy policy |
| A coding CLI you've signed in to on this PC (Claude Code, Grok Build, Codex, GitHub Copilot, Cursor, Factory Droid, Kimi Code, Qwen Code) | The same as for OpenRouter: QuorX hands the chat to that program, which sends it to its own service under your sign-in | Only when you turn that provider on and a chat uses one of its models, under that service's privacy policy |
| A local model server (Ollama, LM Studio, Microsoft Foundry Local, llama.cpp) | Nothing leaves your computer: the calls go to the server on this PC | When a chat uses one of its models |
| [models.dev](https://models.dev) | A request for its public model catalogue (names, limits, prices). Nothing about you | When a provider's model list loads, at most once an hour |
| Package registries (npm, PyPI, crates.io, NuGet, Go, Maven) | The names of packages the agent wants to install | Before an install, to check that each package exists and isn't brand new |
| GitHub | A request for the latest release | When the desktop app checks for updates |
| [quorx.genxmims.org](https://quorx.genxmims.org/privacy) | A request for the News feed and for each article, report or picture that changed, with `QuorX/<version>` as the user agent. Nothing about you, your chats or projects | A little after QuorX starts, a few times a day, and when you press ↻ Check now. Turn it off in ⚙ Settings → Privacy & display; News then shows the copy that came with QuorX |
| Sites the agent opens | Normal web requests from its browser | Only when you or the agent open a page |

Commands the agent runs can of course reach the network themselves (an `npm install`, a `git push`). Those go through
the approval rules described in the [safety layer](docs/REPORT.md#the-safety-layer).

## Your keys

Your OpenRouter key is kept by the local QuorX server. The page only ever sees it masked, and it is never written to
logs or sent anywhere except OpenRouter. The same goes for a key you add for a model maker's own API: it is sent only
to that provider (or the address you set for it in ⚙ Settings → Providers & keys).
