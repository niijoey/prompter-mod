# Prompter, as a Claude Code mod

The Prompter web app, living inside Claude Code (terminal and desktop app, and in the chat on the web).

- **No API key.** It asks Claude through the Claude Code login you already use, so it runs on your normal subscription.
- **No pasting context.** Each time you use it, it reads the repo you are in by itself: repo name and branch, uncommitted changes, recent commits, top-level files, `CLAUDE.md` / `AGENTS.md` / `README.md` / `package.json` (and similar), plus the last few messages between you and Claude in this session.
- **Hand-off in one press.** When the brief looks right, press **Send to Claude** and Claude starts working on it, or **Put in prompt box** to edit it first.

## Using it

| Type this | What happens |
| --- | --- |
| `/yap ok so the thing is...` | "Brief it": cleans up your rambling into decisions, better words and a brief for Claude |
| `/name-it the thing where the page looks done but data is still loading` | "Name it": finds the exact term and writes a brief using it |
| `/check-term hydration \| after login, hydrate the session` | "Check a term": checks the word, and how you used it if you add `\|` and a sentence |
| `/prompter` | Opens the Prompter pane on its own |

In the pane you can keep typing ("Add more") and it re-cleans everything, answer its follow-up question with one press, switch between the three modes, copy, start over, or close it (Esc).

Tip: dictate with your computer's voice typing straight into the Claude Code prompt after `/yap `. Long messages are fine.

## Installing it

In claude.ai, go to [Customize > Plugins](https://claude.ai/customize/plugins), choose **Add > Add marketplace**, enter `niijoey/prompter-mod`, then add Prompter. Or in any Claude Code session (terminal or the desktop app), type:

```
/plugin marketplace add niijoey/prompter-mod
/plugin install prompter@prompter
```

Then start a new session and type `/yap`. The terminal and the desktop app share the same plugins, so one install covers both.

### On Claude Code on the web

Cloud sessions load the plugins you've added to your claude.ai account, so once Prompter is on your account it is there in the cloud too. If you want a backup, add the setup script line from the [repo README](../../README.md) to your cloud environment. Cloud sessions don't show panes, so Prompter puts the result in the chat. Say "go ahead" and Claude works from the brief.

Just trying it once in the terminal, without installing:

```bash
claude --plugin-dir /path/to/prompter-mod/plugins/prompter
```

## Picking the model

It uses `sonnet` by default. To change it, run `/plugin configure prompter@prompter` and set **Prompter model** to `sonnet`, `opus` or `haiku`.

## For developers

- `hooks/register.tsx`: commands, the pane, reading repo context, calling Claude.
- `hooks/prompts.ts`, `hooks/parse.ts`: the web app's instructions and reply checker, adapted.
- `hooks/format.ts`: turns a result into what the pane shows.
- `types/index.d.ts`: the shapes of the results and of the pane's saved state.
- Check it: `claude plugin validate .` and `claude plugin test .` from this folder.

Mods built on Claude Code's function hooks are an early-access feature, so a future Claude Code update may need small changes here.
