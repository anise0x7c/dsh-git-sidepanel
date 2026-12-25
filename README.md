# dsh-git-sidepanel

[![AI-DECLARATION: copilot](https://img.shields.io/badge/䷼%20AI--DECLARATION-copilot-fee2e2?labelColor=fee2e2)](https://ai-declaration.md) [![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness) [![License: MIT](https://img.shields.io/badge/license-MIT-3da639?labelColor=555)](LICENSE)

**English** · [中文](README.zh.md)

![The Source control panel in the right Sidebar, and the commit graph beside it](assets/hero.svg)

A Git sidebar for the DeepSeek Harness (DSH) Web GUI, in the style of VS Code-family editors.

## Features

- **Changes, diffs and commits**: review staged and unstaged changes and their diffs, stage, unstage, discard or commit, view commit details, and choose whether long diff lines wrap on the plugin detail page's Settings tab in Plugins.
- **Commit graph and history**: browse the commit graph and history, check out branches, tags and commits, and manage branches, tags, stashes and remotes.
- **Multiple repositories and worktrees**: discover repositories and linked worktrees around the current Session, select several at once to manage their changes and drafts side by side while the toolbar and commit graph follow the active one, and show or hide the Repositories, Workspace and Commit graph sections independently.
- **Remote operations and repository setup**: fetch, pull, push, sync and publish branches, clone a remote repository, or turn a folder into a new Git repository.
- **AI commit messages**: generate a commit message from the current changes, with the language, model and extra instructions configurable on the plugin detail page's Settings tab in Plugins.
- **Theme and keyboard**: follow the DSH light and dark themes, use the English and Chinese interface, and drive the panel, its menus, prompts and pickers from the keyboard.

Git runs locally on the Host through argument vectors, the plugin stores no credentials, and it is not a multi-user isolation boundary on a shared Host. Normal local Git configuration, including hooks, credential helpers and transports, remains trusted.

## Screenshots

| Dark theme | Light theme |
| --- | --- |
| ![Whole layout, dark theme](assets/full-ui-preview-dark.png) | ![Whole layout, light theme](assets/full-ui-preview-light.png) |

## Install and open

### 1. From a source checkout

Clone this repository, then install and build it before adding the directory through **Plugins → Add plugin** in DSH, or with `install_bundle`:

```bash
pnpm install --frozen-lockfile
pnpm build
```

The source checkout does not ship the generated entries, so an unbuilt directory cannot load. The npm package already includes them, so installing from npm needs no build.

### 2. DSH Market

Install the [dshmarket](https://github.com/dsh-market/dsh-market) plugin, then search for and install `dsh-git-sidepanel`.

### 3. DSH built-in plugin manager

Click the Plugins button in DSH's right sidebar, choose **Add plugin** at the top right, enter `dsh-git-sidepanel` and confirm.

The plugin requires DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` and runs in DSH's Web GUI on Windows, macOS and Linux. Open it from the right Sidebar guide, or press `Ctrl+Shift+G` (`Cmd+Shift+G` on macOS) in the desktop app and on the Windows/macOS Web interface. Linux browsers have no default shortcut; assign one in DSH's keyboard settings.

## Development

Use Node ≥ 24.21 and the pnpm version pinned in `packageManager`. Setup, commands and checks are in [Contributing](<docs/CONTRIBUTING.md>) / [中文](<docs/CONTRIBUTING.zh.md>); module layout is in [Architecture](<docs/ARCHITECTURE.md>) and styles in [Styles](<docs/STYLE.md>).

## License

MIT — see [LICENSE](<LICENSE>). Third-party components and their licenses are listed in [THIRD-PARTY-NOTICES.md](<docs/THIRD-PARTY-NOTICES.md>).
