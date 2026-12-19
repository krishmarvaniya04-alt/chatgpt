# Orbit Browser

Orbit is a small desktop Chromium browser for keeping website logins separate by tab.

## Run it

From this folder, run:

```powershell
npm install
npm start
```

The app serves its local controls at `http://localhost:8080` and opens the actual browser window. Opening that address in Chrome or Edge shows a notice only; a normal website cannot create isolated browser cookie stores.

## Sessions and ChatGPT

- Each tab created with `+` or `Ctrl+T` gets its own persistent Chromium session, including cookies, local storage, and sign-in state.
- Sign in to ChatGPT separately in each tab. Tabs reopen with their previous session after restarting Orbit.
- A website popup opened from another tab shares the opener's session so sign-in flows can complete; the tab label identifies this.
- Use the `⋮` button to clear the active tab's cookies and site data.
- Orbit does not collect or store passwords itself. Chromium stores site data in the app's local user-data folder.
- Some sign-in providers may decline embedded browser windows. If a provider blocks sign-in, use its supported sign-in method or separate regular browser profiles.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+T` | New isolated ChatGPT tab |
| `Ctrl+W` | Close current tab |
| `Ctrl+L` | Focus address bar |
| `Ctrl+R` | Reload |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+1`–`Ctrl+8` | Select a tab |
| `Ctrl+9` | Select the last tab |
| `Alt+Left` / `Alt+Right` | Back / forward |

Run the checks with `npm test` and `npm run test:session-isolation`.
