"use strict";

(function () {
  const api = window.orbit;
  const tabsElement = document.getElementById("tabs");
  const urlInput = document.getElementById("urlInput");
  const backButton = document.getElementById("back");
  const forwardButton = document.getElementById("forward");
  const reloadButton = document.getElementById("reload");
  const lockIcon = document.getElementById("lockIcon");
  const isolationBadge = document.querySelector(".isolation-badge");
  const isolationText = isolationBadge.querySelector("span:last-child");
  const toast = document.getElementById("toast");
  let state = null;
  let toastTimer;

  if (!api) {
    document.getElementById("webOnly").classList.add("show");
    document.querySelectorAll("button, input").forEach((control) => {
      control.disabled = true;
    });
    return;
  }

  function showToast(message, isError) {
    toast.textContent = message;
    toast.className = "toast visible" + (isError ? " error" : "");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.className = "toast";
    }, 3500);
  }

  function render(nextState) {
    state = nextState;
    const active = state.tabs.find((tab) => tab.id === state.activeId);
    tabsElement.replaceChildren();

    state.tabs.forEach((tab) => {
      const tabButton = document.createElement("button");
      tabButton.className = "tab" + (tab.id === state.activeId ? " active" : "") + (tab.loading ? " loading" : "");
      tabButton.type = "button";
      tabButton.setAttribute("role", "tab");
      tabButton.setAttribute("aria-selected", tab.id === state.activeId ? "true" : "false");
      tabButton.title = tab.title + (tab.independent ? " — अलग session" : " — opener ka session");

      const favicon = document.createElement("span");
      favicon.className = "tab-favicon";
      favicon.setAttribute("aria-hidden", "true");
      favicon.textContent = tab.loading ? "◌" : (tab.host ? tab.host.charAt(0).toUpperCase() : "O");

      const title = document.createElement("span");
      title.className = "tab-title";
      title.textContent = tab.title || "New isolated tab";

      const close = document.createElement("span");
      close.className = "tab-close";
      close.setAttribute("role", "button");
      close.setAttribute("aria-label", tab.title + " close");
      close.title = "Close tab";
      close.textContent = "×";
      close.addEventListener("click", (event) => {
        event.stopPropagation();
        api.closeTab(tab.id);
      });

      tabButton.append(favicon, title, close);
      tabButton.addEventListener("click", () => api.activateTab(tab.id));
      tabsElement.appendChild(tabButton);
    });

    if (active) {
      if (document.activeElement !== urlInput) {
        urlInput.value = active.url || "";
      }
      backButton.disabled = !active.canGoBack;
      forwardButton.disabled = !active.canGoForward;
      reloadButton.textContent = active.loading ? "×" : "↻";
      reloadButton.title = active.loading ? "Stop loading" : "Reload (Ctrl+R)";
      lockIcon.textContent = active.url && active.url.startsWith("https://") ? "▣" : "◈";
      lockIcon.style.color = active.url && active.url.startsWith("https://") ? "#7dcaad" : "#b5a5ff";
      isolationText.textContent = active.independent ? "अलग session" : "opener का session";
      isolationBadge.title = active.independent
        ? "Is tab ke cookies, login aur site storage alag hain"
        : "Popup tab, opener ke cookies aur login share karta hai";
    } else {
      urlInput.value = "";
      backButton.disabled = true;
      forwardButton.disabled = true;
    }
  }

  document.getElementById("newTab").addEventListener("click", () => api.createTab("https://chatgpt.com/"));
  document.getElementById("urlForm").addEventListener("submit", (event) => {
    event.preventDefault();
    api.navigate(urlInput.value);
    urlInput.blur();
  });
  document.getElementById("back").addEventListener("click", () => api.goBack());
  document.getElementById("forward").addEventListener("click", () => api.goForward());
  document.getElementById("reload").addEventListener("click", () => api.reload());
  document.getElementById("clearSession").addEventListener("click", () => {
    if (window.confirm("Is tab ke cookies aur site data clear honge. Is tab se aap sign out ho jayenge. Continue?")) {
      api.clearSession();
    }
  });
  document.getElementById("minimize").addEventListener("click", () => api.minimize());
  document.getElementById("maximize").addEventListener("click", () => api.toggleMaximize());
  document.getElementById("closeWindow").addEventListener("click", () => api.closeWindow());

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "t") {
      event.preventDefault();
      api.createTab("https://chatgpt.com/");
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "w") {
      event.preventDefault();
      if (state) api.closeTab(state.activeId);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "l") {
      event.preventDefault();
      urlInput.focus();
      urlInput.select();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "r") {
      event.preventDefault();
      api.reload();
    } else if (event.altKey && event.key === "ArrowLeft") {
      api.goBack();
    } else if (event.altKey && event.key === "ArrowRight") {
      api.goForward();
    } else if (event.key === "Escape" && document.activeElement === urlInput) {
      render(state);
      urlInput.blur();
    }
  });

  api.onState(render);
  api.onToast((notice) => showToast(notice.message, notice.type === "error"));
  api.onFocusAddress(() => {
    urlInput.focus();
    urlInput.select();
  });
  api.getState().then(render).catch((error) => showToast(error.message || "Browser state load nahi ho paya.", true));
}());
