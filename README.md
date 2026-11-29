# Prompter for Claude Code

A Claude Code plugin ("mod") that turns your rambling into the right terms and a clean brief for Claude, using the repo you're in as context. It adds `/yap`, `/name-it`, `/check-term` and `/prompter`. How it works and how to use it: [plugins/prompter/README.md](plugins/prompter/README.md).

## Install

**On your computer (terminal and desktop app):** in claude.ai, go to [Customize > Plugins](https://claude.ai/customize/plugins), choose **Add > Add marketplace**, enter `niijoey/prompter-mod`, then add Prompter. Or in a Claude Code session:

```
/plugin marketplace add niijoey/prompter-mod
/plugin install prompter@prompter
```

**In cloud sessions (Claude Code on the web), on any repo:** once you've added Prompter to your claude.ai account (above), cloud sessions load it from your account too, so there is usually nothing else to do. Type `/yap` in a new cloud session to check.

As a backup, for example if a session ever starts without Prompter, you can also install it from the environment's setup script. At [claude.ai/code](https://claude.ai/code), open your environment's settings and add this line to its **Setup script**:

```bash
curl -fsSL https://raw.githubusercontent.com/niijoey/prompter-mod/main/cloud-setup.sh | bash || true
```

New cloud sessions in that environment then install Prompter from GitHub as they start. If both copies are there, the one from the setup script is used, and they work the same. If the setup script's copy doesn't appear, ask Claude in the session to show you `/tmp/prompter-setup.log`.

Cloud sessions show no panes, so Prompter puts its result in the chat there. Say "go ahead" and Claude works from the brief.

## Checking it

From `plugins/prompter/`: `claude plugin validate .` and `claude plugin test .`
