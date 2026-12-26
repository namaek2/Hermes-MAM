# Hermes MAM (Multi-Account Manager)

**Compare Codex limits and reset times across accounts without leaving Hermes Desktop.**

Check how much quota you have left before starting a long task. MAM reads the limits Hermes reports across your workspaces. It never switches accounts or changes where Hermes sends requests.

[Install](#install-in-hermes-desktop) · [Usage](#using-mam) · [한국어](#한국어) · [Issues](https://github.com/namaek2/Hermes-MAM/issues)

![Work main has 88% of its five-hour limit and 63% of its weekly limit left. Team shared is rate limited.](screenshots/mam-wide.png)

**Why does Work main show 63%?** It has 88% of its five-hour allowance left, but only 63% of its weekly allowance. MAM shows the lower percentage. The 1% limit applies to just one model, so it stays in the details.

*All screenshots use sample data.*

## Install in Hermes Desktop

Use Hermes Desktop with [Hermes 1.0.8 or later](plugin.yaml) and connect your Codex accounts in Hermes. MAM needs no separate login, API key, Python backend, or build step.

1. Open **Hermes Market → Plugins** (or **Capabilities → Plugins** in the classic layout) and choose **Install from Git**.
2. Paste `https://github.com/namaek2/Hermes-MAM.git`, review the revision, and select the **Desktop** component.
3. Install and enable **Hermes MAM**. Search for `Hermes MAM` in the command palette to open the account overview.

<details>
<summary>Manual installation, troubleshooting, and removal</summary>

Use only one installation method. For a manual install, save the raw [desktop/plugin.js](desktop/plugin.js) file as `$HERMES_HOME/desktop-plugins/hermes-mam/plugin.js` on the computer running Desktop. The default path is `~/.hermes/desktop-plugins/hermes-mam/plugin.js`.

Enable MAM in **Plugins**. If it doesn't appear, check the folder name and run **Reload desktop plugins** from the command palette. See the [Hermes Desktop SDK guide](https://hermesagent.com/docs/developer-guide/desktop-plugin-sdk) for the plugin directory layout.

To disable MAM, turn it off in **Plugins**. Remove a Git installation through the plugin manager. For a manual installation, remove only the `hermes-mam` folder you created. Local display preferences are separate.

</details>

## Using MAM

- **Check the active workspace.** Switch to **Advanced** mode. In the classic layout, click an account percentage in the status bar. In the redesigned layout, open **System** on the side rail, expand the **System** section, and select the MAM entry. The popover lists all visible accounts in the active workspace.
- **Compare accounts.** On the full MAM page, choose **Add to comparison** on at least two visible accounts. If you have multiple workspaces, select **All workspaces** to compare across them. **Remove from comparison** takes an account out of the comparison without hiding it.
- **Give an account a shorter name.** In **Account controls**, choose **Rename**. Edit the prefilled name and press Enter or **Save**. Choose **Cancel** or press Escape to discard an edit. Once you set a custom name, **Reset** restores the original label. Only MAM uses this name.
- **Choose what stays visible.** Use **Hide** or **Show** to change the list. **Display style** lets you switch between a percentage, a bar, and a ring. None of these settings changes account priority.

> If your build shows **Pin** and **Unpin**, those are the comparison controls. The text box under **Account controls** is for a local display name. In that interface, edits save as you type.

<details>
<summary>Small screens: account controls in English and the popover in Korean</summary>

![Account limits and the Rename, Add to comparison, and Hide controls in a narrow window.](screenshots/mam-narrow.png)
![Korean dark-mode popover showing chat counters separately from account quota.](screenshots/narrow-ko-dark-popover.png)

</details>

## Reading the numbers

**Account percentages mean remaining, not used.** MAM looks at each account separately and shows the lowest remaining percentage among its fresh account-wide limits. A positive amount below 1% appears as `<1%`. A reported `0%` means that allowance is exhausted.

**A missing reading isn't zero.** If Hermes has no current reading, MAM shows the reason when available, such as stale data, an offline gateway, or a sign-in problem. The timestamp is when this device checked, not a guarantee of when the provider updated its data. Use **Refresh** to check again or **Open Connections** to fix a sign-in problem in Hermes.

**Focused chat** shows the current conversation's request and token counts when Hermes provides them. These counts don't measure subscription quota, identify which account served a request, or include past conversations.

## 한국어

Hermes MAM은 Hermes Desktop에서 여러 Codex 계정의 **남은 한도와 초기화 시각**을 비교하는 플러그인입니다. 5시간 한도가 88%, 주간 한도가 63% 남았다면 두 값 중 더 낮은 **63%**를 표시합니다. 모델별 한도와 현재 대화의 토큰 수는 따로 보여 줍니다.

1. **Hermes Market → Plugins** 또는 **Capabilities → Plugins**에서 **Install from Git**을 선택하세요.
2. `https://github.com/namaek2/Hermes-MAM.git`을 붙여 넣고 **Desktop** 구성 요소를 설치한 뒤 Hermes MAM을 켜세요.
3. 명령 팔레트에서 `Hermes MAM`을 열고 계정 두 개 이상에서 **비교에 추가**를 누르세요. **계정 설정 → 이름 변경**에서 MAM에만 쓸 이름을 지정할 수 있습니다.

**고정(Pin)** 버튼이 보인다면 이 버튼으로 비교할 계정을 선택하세요. 이 화면에서 계정 옆의 빈칸은 표시 이름을 입력하는 곳이며, 입력 즉시 저장됩니다. 계정을 숨기거나 이름을 바꿔도 실제 로그인 정보나 요청을 처리할 계정은 바뀌지 않습니다.

## Storage and privacy

MAM saves display names, comparison choices, visibility, and display style on this device. It doesn't sync these preferences or save credentials, chat transcripts, or raw provider responses. MAM masks email addresses, URLs, and common token patterns in labels. Keep secrets out of display names and review screenshots before sharing them.

<details>
<summary>Storage format and data sources</summary>

The plugin uses one `ctx.storage` key, `hermes-mam.prefs.v1`. The example below uses a placeholder for the account key.

```json
{
  "version": 1,
  "shape": "percentage",
  "accounts": {
    "<64-char scoped SHA-256>": { "alias": "Work main", "pinned": true }
  }
}
```

- `shape` is `percentage`, `bar`, or `ring`. Each account can store `alias` (up to 40 characters), `pinned` (comparison), and `hidden`. MAM drops unknown fields and invalid keys. It writes preferences only after a user edit.
- Account keys are scoped to the connection, profile, provider, and account. MAM uses SHA-256 keys rather than raw identifiers. If an account ID is missing or duplicated, MAM cannot save settings for that row.
- The status bar requests `model.options` for the active workspace. Opening the popover does not query every workspace. The full page reads up to 32 workspace routes, three at a time, with per-request and overall timeouts. Polling requires a mounted view and an open gateway.
- For chat counters, MAM checks the focused session and its owner against `host.state.focusedUsage`. On hosts without that SDK state, it can request `session.usage` for the matching session. MAM uses `host.requestProfile()` for routed reads. The `host.request()` fallback is restricted to the exact active scope. **Open Connections** opens Hermes settings only when you click it. MAM cannot start a sign-in flow.

</details>

## Development and tests

[desktop/plugin.js](desktop/plugin.js) is the entire runtime. It uses the React and SDK modules supplied by Hermes Desktop. From the repository root, run the Node tests without installing dependencies:

```sh
npm test
```

<details>
<summary>Run the Chromium UI tests</summary>

Set the following environment variables using a Hermes Desktop development checkout and a Playwright installation:

| Variable | Value |
| --- | --- |
| `MAM_DESKTOP_MODULES` | Desktop's `node_modules` directory or its parent, with Vite, React, ReactDOM, `@tanstack/react-query`, `radix-ui`, and `nanostores`. |
| `MAM_PLAYWRIGHT` | Path to `playwright` or `playwright-core`, its entry file, or the containing `node_modules` directory. |
| `MAM_EVIDENCE` | Output directory for screenshots and per-case results in `evidence.json`. Choose a path outside this repository. |
| `MAM_BROWSER` | Optional Chromium executable. Otherwise Playwright uses its bundled browser. |
| `TMPDIR` | Optional temporary Vite cache location. Defaults to the system temporary directory. |

```sh
npm run test:browser
```

The [browser fixture](tests/fixture/qa.mjs) starts Vite on a temporary loopback port and loads the unmodified plugin in Chromium. It uses synthetic host responses and storage. Tests cover English and Korean, light and dark themes, narrow layouts, keyboard controls, saved preferences, masking, and missing data. They don't verify activation in a running Desktop session.

</details>

## Feedback

[Open an issue](https://github.com/namaek2/Hermes-MAM/issues) with your Hermes version, Desktop layout, and what you expected to see. If a percentage looks wrong, include the account-wide and model-specific values separately. Please omit account identifiers and credentials.

## Author and license

Hermes MAM was created by [namaek2](https://github.com/namaek2).

[MIT](LICENSE)
